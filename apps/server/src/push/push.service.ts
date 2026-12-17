import { hkdfSync } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, gt, isNull, schema, type Db } from '@tramaki/db';
import {
  LOCALES,
  notificationLink,
  notificationQuery,
  pushText,
  type AppNotification,
  type Locale,
  type PushSubscriptionInput,
} from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { INTEGRATION_SECRET } from '../integrations/oauth-tokens.js';
import { openToken, sealToken } from '../integrations/token-crypto.js';
import { onNotification } from '../notifications/notifications.js';
import { createVapidKey, pushRequest, vapidPublicKey, type VapidKey } from './web-push.js';

const { instanceSetting, notification, pushSubscription, session } = schema;

export const PUSH_CONFIG = Symbol('PUSH_CONFIG');
export interface PushConfig {
  /** Contato que o serviço de push pede no pedido: o endereço desta instalação. */
  subject: string;
  fetch: typeof fetch;
}

const SETTING = 'push.vapid';
/** Aparelho que não existe mais (404, 410), ou inscrito com outra chave do server (401, 403). */
const GONE = new Set([401, 403, 404, 410]);

/** Avisos no aparelho com o app fechado (ADR 0037). Falha aqui nunca atrapalha a notificação no app. */
@Injectable()
export class PushService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PushService.name);
  private readonly sealKey: Buffer;
  private key: Promise<VapidKey> | null = null;
  private unsubscribe?: () => void;
  private readonly sending = new Set<Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(INTEGRATION_SECRET) secret: string,
    @Inject(PUSH_CONFIG) private readonly config: PushConfig,
  ) {
    this.sealKey = Buffer.from(hkdfSync('sha256', secret, '', 'tramaki-push-key', 32));
  }

  onApplicationBootstrap(): void {
    this.unsubscribe = onNotification((id) => {
      const task = this.deliver(id)
        .catch((error: unknown) => this.logger.warn(`Push não enviado: ${reason(error)}`))
        .finally(() => this.sending.delete(task));
      this.sending.add(task);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    this.unsubscribe?.();
    await Promise.all(this.sending);
  }

  async publicKey(): Promise<string> {
    return vapidPublicKey(await this.vapid());
  }

  /** Um aparelho tem um dono só: outra conta no mesmo navegador toma o lugar da anterior. */
  async subscribe(
    { endpoint, keys, locale }: PushSubscriptionInput,
    owner: { userId: string; sessionId: string },
  ): Promise<void> {
    const values = { ...owner, ...keys, locale };
    await this.db
      .insert(pushSubscription)
      .values({ endpoint, ...values })
      .onConflictDoUpdate({ target: pushSubscription.endpoint, set: values });
  }

  async remove(endpoint: string, userId: string): Promise<void> {
    await this.db
      .delete(pushSubscription)
      .where(and(eq(pushSubscription.endpoint, endpoint), eq(pushSubscription.userId, userId)));
  }

  /** Lê do banco depois do commit: transação desfeita não vira aviso. */
  private async deliver(id: string): Promise<void> {
    const rows = await this.db
      .select({
        type: notification.type,
        data: notification.data,
        endpoint: pushSubscription.endpoint,
        p256dh: pushSubscription.p256dh,
        auth: pushSubscription.auth,
        locale: pushSubscription.locale,
      })
      .from(notification)
      .innerJoin(pushSubscription, eq(pushSubscription.userId, notification.userId))
      .innerJoin(session, eq(session.id, pushSubscription.sessionId))
      .where(
        and(
          eq(notification.id, id),
          isNull(notification.readAt),
          gt(session.expiresAt, new Date()),
        ),
      );
    if (!rows.length) return;
    const key = await this.vapid();
    await Promise.all(
      rows.map((row) => {
        const item = { type: row.type, data: row.data } as AppNotification;
        const locale = LOCALES.find((value) => value === row.locale) ?? 'pt-BR';
        return this.send(row, payloadOf(id, item, locale), key);
      }),
    );
  }

  private async send(
    target: { endpoint: string; p256dh: string; auth: string },
    payload: unknown,
    key: VapidKey,
  ): Promise<void> {
    const host = new URL(target.endpoint).host;
    let request: RequestInit;
    try {
      request = pushRequest(target, payload, key, this.config.subject);
    } catch {
      // Chave inválida: nunca vai funcionar.
      await this.forget(target.endpoint);
      return;
    }
    try {
      const response = await this.config.fetch(target.endpoint, request);
      await response.body?.cancel();
      if (GONE.has(response.status)) await this.forget(target.endpoint);
      else if (!response.ok) this.logger.warn(`Push recusado por ${host}: ${response.status}`);
    } catch (error) {
      this.logger.warn(`Push não chegou a ${host}: ${reason(error)}`);
    }
  }

  private async forget(endpoint: string): Promise<void> {
    await this.db.delete(pushSubscription).where(eq(pushSubscription.endpoint, endpoint));
  }

  private vapid(): Promise<VapidKey> {
    this.key ??= this.loadKey().catch((error: unknown) => {
      this.key = null;
      throw error;
    });
    return this.key;
  }

  /**
   * A chave nasce no primeiro uso e fica no banco, cifrada. Com outro BETTER_AUTH_SECRET ela não abre:
   * nasce outra, e os aparelhos se inscrevem de novo ao abrir o app.
   */
  private async loadKey(): Promise<VapidKey> {
    const read = async () => {
      const [row] = await this.db
        .select({ value: instanceSetting.value })
        .from(instanceSetting)
        .where(eq(instanceSetting.key, SETTING));
      const plain = typeof row?.value === 'string' ? openToken(this.sealKey, row.value) : null;
      return plain ? (JSON.parse(plain) as VapidKey) : null;
    };
    const saved = await read();
    if (saved) return saved;
    const value = sealToken(this.sealKey, JSON.stringify(createVapidKey()));
    await this.db.transaction(async (tx) => {
      // Dois pedidos ao mesmo tempo: o segundo espera e fica com a chave do primeiro.
      const inserted = await tx
        .insert(instanceSetting)
        .values({ key: SETTING, value })
        .onConflictDoNothing()
        .returning({ key: instanceSetting.key });
      if (inserted.length) return;
      const [row] = await tx
        .select({ value: instanceSetting.value })
        .from(instanceSetting)
        .where(eq(instanceSetting.key, SETTING))
        .for('update');
      if (typeof row?.value === 'string' && openToken(this.sealKey, row.value)) return;
      await tx.update(instanceSetting).set({ value }).where(eq(instanceSetting.key, SETTING));
    });
    return (await read())!;
  }
}

/** Formato do service worker do Angular: ele mostra o aviso e abre o endereço no toque. */
function payloadOf(id: string, item: AppNotification, locale: Locale) {
  const path = notificationLink(item)?.map(encodeSegment).join('/') ?? '/';
  const query = notificationQuery(item);
  return {
    notification: {
      ...pushText(item, locale),
      icon: '/brand/icon-192.png',
      tag: id,
      lang: locale,
      data: {
        onActionClick: {
          default: {
            operation: 'navigateLastFocusedOrOpen',
            url: query ? `${path}?${new URLSearchParams(query).toString()}` : path,
          },
        },
      },
    },
  };
}

const encodeSegment = (segment: string, index: number) =>
  index ? encodeURIComponent(segment) : segment;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
