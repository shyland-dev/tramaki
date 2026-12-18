import { hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, schema, sql, type Db } from '@tramaki/db';
import {
  isWebhookUrl,
  MAX_WEBHOOKS,
  type AuditAction,
  type Locale,
  type WebhookCreate,
  type WebhookErrorCode,
  type WebhookEvent,
  type WebhookList,
  type WebhookUpdate,
} from '@tramaki/shared';
import { recordAudit, type Actor } from '../audit/audit.js';
import { brandNameOf } from '../branding/branding.service.js';
import { DB } from '../db/db.token.js';
import { onWorkspaceAction, workspaceChanges } from '../events/workspace-events.js';
import { INTEGRATION_SECRET } from '../integrations/oauth-tokens.js';
import { openToken, sealToken } from '../integrations/token-crypto.js';
import { BlockedAddressError, postOutbound } from './outbound.js';
import { signatureHeaders, webhookBody, type WebhookMessage } from './webhook-message.js';
import { WEBHOOK_ACTIONS } from './webhook-queue.js';

const { auditEvent, page, space, webhook, webhookDelivery, workspace } = schema;

export const WEBHOOK_CONFIG = Symbol('WEBHOOK_CONFIG');
export interface WebhookConfig {
  /** Endereço do app, para o link do aviso. */
  publicUrl: string;
  /** Libera rede interna e http (`WEBHOOK_PRIVATE_NETWORK`). */
  allowPrivate: boolean;
}

type Webhook = typeof webhook.$inferSelect;

/** Espera de cada nova tentativa; depois da última, o aviso é descartado. */
const RETRY_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
/** Se o server cair no meio de um envio, outra tentativa pega a linha depois disto. */
const LEASE = sql`now() + interval '5 minutes'`;
const CHECK_MS = 60_000;
const BATCH = 10;

/** Resultado de um envio: sem `error`, o destino recebeu. */
interface Outcome {
  error: WebhookErrorCode | null;
  httpStatus: number | null;
  /** Vale a pena tentar de novo. */
  retry: boolean;
}

/** Avisos para fora do Tramaki (ADR 0042). A rota confere `workspace:manage`. */
@Injectable()
export class WebhooksService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly key: Buffer;
  private timer?: NodeJS.Timeout;
  private unsubscribe?: () => void;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(INTEGRATION_SECRET) secret: string,
    @Inject(WEBHOOK_CONFIG) private readonly config: WebhookConfig,
  ) {
    this.key = Buffer.from(hkdfSync('sha256', secret, '', 'tramaki-webhook', 32));
  }

  onApplicationBootstrap(): void {
    this.unsubscribe = onWorkspaceAction((_workspaceId, action: AuditAction) => {
      if (WEBHOOK_ACTIONS[action]) void this.deliver();
    });
    // Novas tentativas, e o que ficou na fila com o server parado.
    this.timer = setInterval(() => void this.deliver(), CHECK_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.unsubscribe?.();
    clearInterval(this.timer);
    await this.running;
  }

  async list(workspaceId: string): Promise<WebhookList> {
    const rows = await this.db
      .select({
        webhook,
        pending: this.db.$count(webhookDelivery, eq(webhookDelivery.webhookId, webhook.id)),
      })
      .from(webhook)
      .where(eq(webhook.workspaceId, workspaceId))
      .orderBy(webhook.createdAt);
    return {
      webhooks: rows.map(({ webhook: row, pending }) => ({
        id: row.id,
        kind: row.kind,
        name: row.name,
        host: row.host,
        events: row.events as WebhookEvent[],
        includeRestricted: row.includeRestricted,
        locale: row.locale as Locale,
        lastAt: row.lastAt?.toISOString() ?? null,
        error: row.error as WebhookErrorCode | null,
        httpStatus: row.httpStatus,
        pending,
      })),
    };
  }

  async create(
    workspaceId: string,
    { url, ...input }: WebhookCreate,
    actor: Actor,
  ): Promise<WebhookList> {
    const secret =
      input.kind === 'custom' ? `whsec_${randomBytes(32).toString('base64')}` : undefined;
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      // A linha do workspace serializa a conta do limite.
      await tx
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        .for('update');
      if ((await tx.$count(webhook, eq(webhook.workspaceId, workspaceId))) >= MAX_WEBHOOKS)
        throw new ConflictException(`O limite é de ${MAX_WEBHOOKS} avisos por workspace.`);
      await tx.insert(webhook).values({
        id,
        workspaceId,
        ...input,
        ...this.address(url),
        secret: secret ? sealToken(this.key, secret) : null,
      });
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'webhook.created',
        target: { type: 'webhook', id, label: input.name },
        data: { kind: input.kind, events: input.events },
      });
    });
    return { ...(await this.list(workspaceId)), ...(secret && { secret }) };
  }

  async update(
    workspaceId: string,
    id: string,
    { url, ...input }: WebhookUpdate,
    actor: Actor,
  ): Promise<WebhookList> {
    const current = await this.require(workspaceId, id);
    if (url && !isWebhookUrl(current.kind, url))
      throw new BadRequestException('Este endereço não é de um webhook desse serviço.');
    await this.db.transaction(async (tx) => {
      await tx
        .update(webhook)
        .set({
          ...input,
          ...(url && { ...this.address(url), error: null, httpStatus: null, lastAt: null }),
        })
        .where(eq(webhook.id, id));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'webhook.updated',
        target: { type: 'webhook', id, label: input.name },
        data: { kind: current.kind, events: input.events },
      });
    });
    return this.list(workspaceId);
  }

  async remove(workspaceId: string, id: string, actor: Actor): Promise<WebhookList> {
    const current = await this.require(workspaceId, id);
    await this.db.transaction(async (tx) => {
      await tx.delete(webhook).where(eq(webhook.id, id));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'webhook.removed',
        target: { type: 'webhook', id, label: current.name },
        data: { kind: current.kind },
      });
    });
    return this.list(workspaceId);
  }

  /** Mensagem de teste, na hora e sem nova tentativa. O resultado fica no próprio aviso. */
  async test(workspaceId: string, id: string): Promise<WebhookList> {
    const hook = await this.require(workspaceId, id);
    const [found] = await this.db
      .select({ id: workspace.id, name: workspace.name, slug: workspace.slug })
      .from(workspace)
      .where(eq(workspace.id, workspaceId));
    const { slug, ...target } = found!;
    await this.mark(
      hook.id,
      await this.send(hook, randomUUID(), {
        event: 'test',
        at: new Date(),
        workspace: target,
        url: `${this.config.publicUrl}/w/${slug}`,
      }),
    );
    return this.list(workspaceId);
  }

  /** Entrega o que está na fila e já pode sair. Um por vez no processo; pedido no meio vira outra volta. */
  deliver(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        while (!this.stopped && (await this.batch()) === BATCH);
      } while (this.again && !this.stopped);
    })()
      .catch((error: unknown) => this.logger.warn(`Fila de avisos: ${reason(error)}`))
      .finally(() => (this.running = null));
    return this.running;
  }

  private async batch(): Promise<number> {
    const claimed = await this.db
      .update(webhookDelivery)
      .set({ attempts: sql`${webhookDelivery.attempts} + 1`, nextAt: LEASE })
      .where(
        sql`${webhookDelivery.id} in (
          select id from webhook_delivery where next_at <= now()
          order by next_at limit ${BATCH} for update skip locked)`,
      )
      .returning();
    await Promise.all(
      claimed.map((delivery) =>
        this.process(delivery).catch((error: unknown) =>
          this.logger.warn(`Aviso externo não enviado: ${reason(error)}`),
        ),
      ),
    );
    return claimed.length;
  }

  private async process(delivery: typeof webhookDelivery.$inferSelect): Promise<void> {
    const found = await this.message(delivery);
    const where = eq(webhookDelivery.id, delivery.id);
    if (!found) {
      await this.db.delete(webhookDelivery).where(where);
      return;
    }
    const outcome = await this.send(found.hook, delivery.id, found.message);
    const wait = outcome.retry ? RETRY_MS[delivery.attempts - 1] : undefined;
    if (wait)
      await this.db
        .update(webhookDelivery)
        .set({ nextAt: new Date(Date.now() + wait) })
        .where(where);
    else await this.db.delete(webhookDelivery).where(where);
    await this.mark(found.hook.id, outcome);
    workspaceChanges.publish(delivery.workspaceId, 'workspace');
  }

  /** Null quando não há mais o que avisar: página excluída ou em space restrito sem autorização. */
  private async message({
    webhookId,
    eventId,
  }: {
    webhookId: string;
    eventId: string;
  }): Promise<{ hook: Webhook; message: WebhookMessage } | null> {
    const [row] = await this.db
      .select({
        hook: webhook,
        event: auditEvent,
        workspace: { id: workspace.id, name: workspace.name },
        slug: workspace.slug,
        page: { id: page.id, deletedAt: page.deletedAt },
        space: { id: space.id, name: space.name, restricted: space.restricted },
      })
      .from(auditEvent)
      .innerJoin(webhook, eq(webhook.id, webhookId))
      .innerJoin(workspace, eq(workspace.id, auditEvent.workspaceId))
      .innerJoin(page, eq(page.id, auditEvent.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .where(and(eq(auditEvent.id, eventId), eq(webhook.workspaceId, auditEvent.workspaceId)));
    if (!row || row.page.deletedAt) return null;
    if (row.space.restricted && !row.hook.includeRestricted) return null;
    const event = WEBHOOK_ACTIONS[row.event.action as AuditAction];
    if (!event) return null;
    const data = row.event.data as Record<string, unknown>;
    const path =
      event === 'page.published'
        ? `p/${encodeURIComponent(row.page.id)}/prod`
        : `publish/${encodeURIComponent(String(data['promotionId']))}`;
    return {
      hook: row.hook,
      message: {
        event,
        at: row.event.createdAt,
        workspace: row.workspace,
        url: `${this.config.publicUrl}/w/${row.slug}/${path}`,
        by: row.event.actorName,
        space: { id: row.space.id, name: row.space.name },
        page: { id: row.page.id, title: row.event.targetLabel },
        revision: Number(data['number']),
      },
    };
  }

  private async send(hook: Webhook, id: string, message: WebhookMessage): Promise<Outcome> {
    const url = openToken(this.key, hook.url);
    const secret = hook.secret && openToken(this.key, hook.secret);
    if (!url || (secret === null && hook.kind === 'custom'))
      return { error: 'unreadable', httpStatus: null, retry: false };
    const brand = await brandNameOf(this.db);
    const body = JSON.stringify(webhookBody(hook.kind, message, hook.locale as Locale, brand));
    try {
      const status = await postOutbound(
        url,
        body,
        secret ? signatureHeaders(secret, id, body) : {},
        this.config,
      );
      if (status >= 200 && status < 300) return { error: null, httpStatus: null, retry: false };
      const retry = status >= 500 || status === 408 || status === 429;
      return { error: 'rejected', httpStatus: status, retry };
    } catch (error) {
      if (error instanceof BlockedAddressError)
        return { error: 'blocked', httpStatus: null, retry: false };
      // Só o host no log: o endereço completo é um segredo.
      this.logger.warn(`Aviso externo não chegou a ${hook.host}: ${reason(error)}`);
      return { error: 'unreachable', httpStatus: null, retry: true };
    }
  }

  private async mark(id: string, { error, httpStatus }: Outcome): Promise<void> {
    await this.db
      .update(webhook)
      .set({ error, httpStatus, lastAt: new Date() })
      .where(eq(webhook.id, id));
  }

  private async require(workspaceId: string, id: string): Promise<Webhook> {
    const [row] = await this.db
      .select()
      .from(webhook)
      .where(and(eq(webhook.workspaceId, workspaceId), eq(webhook.id, id)));
    if (!row) throw new NotFoundException('Aviso não encontrado');
    return row;
  }

  private address(url: string): { url: string; host: string } {
    return { url: sealToken(this.key, url), host: new URL(url).host };
  }
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
