import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, schema, sql, type Db } from '@tramaki/db';
import {
  diffMarkdown,
  isPromotionOutdated,
  type PromotionDetail,
  type PromotionError,
  type PromotionListQuery,
  type PromotionRequest,
  type PromotionStatus,
  type ProductionView,
  type PublishedPage,
  type RevisionOrigin,
  type RevisionSummary,
} from '@tramaki/shared';
import { recordAudit, type Actor, type DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import {
  notifyPromotionDecided,
  notifyPromotionRequested,
  promotionAuthor,
} from '../notifications/notifications.js';
import { WikiService } from '../pages/wiki.service.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { SessionsService } from '../sessions/sessions.service.js';

const { promotionRequest, productionHead, revision, page, space, user } = schema;

type PromotionRow = typeof promotionRequest.$inferSelect & { pageTitle: string; spaceId: string };

function conflict(code: PromotionError['code'], message: string): ConflictException {
  const body: PromotionError = { code, message };
  return new ConflictException(body);
}

/**
 * Promoção Staging → Produção (regra 1, ADR 0009). Pedir congela o rascunho numa revisão imutável e abre o
 * pedido (um por página: o novo substitui o anterior). Só pessoas com `promotion:approve` decidem; agentes
 * nunca (regra 3). Aprovar troca o ProductionHead na mesma transação do pedido e da auditoria.
 */
@Injectable()
export class PromotionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
    private readonly revisions: RevisionsService,
    private readonly sessions: SessionsService,
  ) {}

  /** Revisão publicada da página, ou null se ainda não foi publicada. */
  async production(workspaceId: string, pageId: string): Promise<RevisionSummary | null> {
    const [head] = await this.db
      .select({ revisionId: productionHead.revisionId })
      .from(productionHead)
      .where(and(eq(productionHead.workspaceId, workspaceId), eq(productionHead.pageId, pageId)))
      .limit(1);
    if (!head) return null;
    return (await this.summaries([head.revisionId])).get(head.revisionId) ?? null;
  }

  /** Versão publicada da página com quem aprovou (leitura da Produção). */
  async published(workspaceId: string, pageId: string): Promise<ProductionView> {
    const current = await this.wiki.getPage(workspaceId, pageId);
    const [head] = await this.db
      .select({
        revisionId: productionHead.revisionId,
        promotionId: productionHead.promotionId,
        publishedAt: productionHead.updatedAt,
        approvedById: promotionRequest.decidedBy,
        approvedByName: promotionRequest.decidedByName,
      })
      .from(productionHead)
      .innerJoin(promotionRequest, eq(promotionRequest.id, productionHead.promotionId))
      .where(and(eq(productionHead.workspaceId, workspaceId), eq(productionHead.pageId, pageId)))
      .limit(1);
    if (!head)
      return {
        page: current,
        revision: null,
        publishedAt: null,
        approvedBy: null,
        promotionId: null,
      };
    return {
      page: current,
      revision: await this.revisions.get(workspaceId, pageId, head.revisionId),
      publishedAt: head.publishedAt.toISOString(),
      approvedBy: head.approvedByName ? { id: head.approvedById, name: head.approvedByName } : null,
      promotionId: head.promotionId,
    };
  }

  /** Páginas publicadas do workspace (não excluídas). */
  async publishedPages(workspaceId: string): Promise<PublishedPage[]> {
    const rows = await this.db
      .select({
        pageId: productionHead.pageId,
        title: page.title,
        slug: page.slug,
        spaceId: space.id,
        spaceName: space.name,
        revisionNumber: revision.number,
        publishedAt: productionHead.updatedAt,
        approvedByName: promotionRequest.decidedByName,
      })
      .from(productionHead)
      .innerJoin(revision, eq(revision.id, productionHead.revisionId))
      .innerJoin(page, eq(page.id, productionHead.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .leftJoin(promotionRequest, eq(promotionRequest.id, productionHead.promotionId))
      .where(and(eq(productionHead.workspaceId, workspaceId), isNull(page.deletedAt)))
      .orderBy(space.name, page.title);
    return rows.map((row) => ({ ...row, publishedAt: row.publishedAt.toISOString() }));
  }

  async list(workspaceId: string, query: PromotionListQuery): Promise<PromotionRequest[]> {
    const rows = await this.rows(
      and(
        eq(promotionRequest.workspaceId, workspaceId),
        query.status === 'all' ? undefined : eq(promotionRequest.status, query.status),
        query.pageId ? eq(promotionRequest.pageId, query.pageId) : undefined,
      ),
    );
    return this.toRequests(rows);
  }

  /** Pedido aberto da página, ou null. */
  async open(workspaceId: string, pageId: string): Promise<PromotionRequest | null> {
    const [found] = await this.list(workspaceId, { status: 'open', pageId });
    return found ?? null;
  }

  /** Pedido com o diff contra o que está na Produção agora. */
  async get(workspaceId: string, promotionId: string): Promise<PromotionDetail> {
    const [row] = await this.rows(
      and(eq(promotionRequest.workspaceId, workspaceId), eq(promotionRequest.id, promotionId)),
    );
    if (!row) throw new NotFoundException('Pedido não encontrado');
    const [request] = await this.toRequests([row]);
    const production = await this.production(workspaceId, row.pageId);
    // Pedido decidido mostra o que ele mudou; aberto, o que mudaria na Produção de agora.
    const fromId = row.status === 'open' ? (production?.id ?? null) : row.baseRevisionId;
    const fromMd = fromId ? await this.contentMd(fromId) : '';
    const lines = diffMarkdown(fromMd, await this.contentMd(row.revisionId));
    return {
      ...request!,
      production,
      lines,
      added: lines.filter((line) => line.type === 'added').length,
      removed: lines.filter((line) => line.type === 'removed').length,
      outdated:
        row.status === 'open' &&
        isPromotionOutdated(request!.revision.number, production?.number ?? null),
    };
  }

  /**
   * Pede a publicação do Staging atual. Se o rascunho (sessão) é mais novo que a última revisão, ele vira
   * uma revisão imutável primeiro (`origin=session`). Um pedido aberto da mesma página é substituído.
   */
  async request(
    workspaceId: string,
    pageId: string,
    actor: Actor,
    message: string | undefined,
  ): Promise<PromotionRequest> {
    const current = await this.wiki.getPage(workspaceId, pageId);
    let head = await this.revisions.get(workspaceId, pageId, null);
    const draft = await this.sessions.draft(workspaceId, pageId);
    const draftIsNewer =
      draft && (!head || Date.parse(draft.updatedAt) >= Date.parse(head.createdAt));
    if (draft && draftIsNewer && draft.contentMd !== (head?.contentMd ?? '')) {
      head = await this.revisions.create({
        workspaceId,
        pageId,
        actor,
        origin: 'session',
        content: draft.content,
        baseRevisionId: head?.id ?? null,
      });
    }
    if (!head)
      throw conflict('nothing_to_promote', 'A página ainda não tem conteúdo para publicar.');
    const target = head;

    const id = await this.db.transaction(async (tx) => {
      // Trava a página: pedidos e aprovações da mesma página entram em fila.
      await tx.execute(sql`select 1 from ${page} where ${page.id} = ${pageId} for update`);
      const production = await this.productionNumber(tx, pageId);
      if (production && production.revisionId === target.id)
        throw conflict('nothing_to_promote', 'A Produção já está com esta versão da página.');
      const [previous] = await tx
        .select()
        .from(promotionRequest)
        .where(and(eq(promotionRequest.pageId, pageId), eq(promotionRequest.status, 'open')))
        .limit(1);
      // O mesmo pedido de novo (ex.: clique duplo) devolve o que já existe.
      if (previous?.revisionId === target.id) return previous.id;
      const newId = randomUUID();
      if (previous) {
        await tx
          .update(promotionRequest)
          .set({
            status: 'cancelled',
            decidedBy: actor.type === 'user' ? actor.id : null,
            decidedByName: actor.name,
            decidedAt: new Date(),
            decisionComment: 'Substituído por um pedido mais novo.',
          })
          .where(eq(promotionRequest.id, previous.id));
        await recordAudit(tx, {
          workspaceId,
          actor,
          action: 'promotion.cancelled',
          target: { type: 'page', id: pageId, label: current.title },
          pageId,
          data: { promotionId: previous.id, replacedBy: newId },
        });
      }
      await tx.insert(promotionRequest).values({
        id: newId,
        workspaceId,
        pageId,
        revisionId: target.id,
        baseRevisionId: production?.revisionId ?? null,
        message: message || null,
        requestedByType: actor.type === 'agent' ? 'agent' : 'user',
        requestedBy: actor.type === 'user' ? actor.id : null,
        requestedByName: actor.name,
      });
      const lines = diffMarkdown(
        production ? await this.contentMd(production.revisionId, tx) : '',
        target.contentMd,
      );
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'promotion.requested',
        target: { type: 'page', id: pageId, label: current.title },
        pageId,
        data: {
          promotionId: newId,
          revisionId: target.id,
          number: target.number,
          previousRevisionId: production?.revisionId ?? null,
          added: lines.filter((line) => line.type === 'added').length,
          removed: lines.filter((line) => line.type === 'removed').length,
        },
      });
      await notifyPromotionRequested(tx, {
        workspaceId,
        promotionId: newId,
        pageId,
        actor,
        comment: message,
      });
      return newId;
    });
    const [created] = await this.toRequests(await this.rows(eq(promotionRequest.id, id)));
    return created!;
  }

  /** Aprova: a revisão do pedido vira a Produção da página. */
  async approve(
    workspaceId: string,
    promotionId: string,
    actor: Actor,
    comment: string | undefined,
  ): Promise<PromotionDetail> {
    // Regra 3: nenhum caminho deixa um agente aprovar, mesmo que o controller mude.
    if (actor.type !== 'user') {
      const body: PromotionError = {
        code: 'agent_cannot_approve',
        message: 'Só uma pessoa com papel de revisor pode aprovar.',
      };
      throw new ForbiddenException(body);
    }
    await this.decide(workspaceId, promotionId, actor, 'approved', comment);
    return this.get(workspaceId, promotionId);
  }

  async reject(
    workspaceId: string,
    promotionId: string,
    actor: Actor,
    comment: string | undefined,
  ): Promise<PromotionDetail> {
    if (actor.type !== 'user') {
      const body: PromotionError = {
        code: 'agent_cannot_approve',
        message: 'Só uma pessoa com papel de revisor pode recusar.',
      };
      throw new ForbiddenException(body);
    }
    await this.decide(workspaceId, promotionId, actor, 'rejected', comment);
    return this.get(workspaceId, promotionId);
  }

  /** Quem pediu (ou um revisor) desiste do pedido. */
  async cancel(workspaceId: string, promotionId: string, actor: Actor): Promise<PromotionDetail> {
    await this.decide(workspaceId, promotionId, actor, 'cancelled', undefined);
    return this.get(workspaceId, promotionId);
  }

  /** Quem pediu, para o controller decidir se pode cancelar sem `promotion:approve`. */
  /** Página do pedido (para conferir o acesso ao space dela, ADR 0025). */
  async pageOf(workspaceId: string, promotionId: string): Promise<string> {
    const [row] = await this.db
      .select({ pageId: promotionRequest.pageId })
      .from(promotionRequest)
      .where(
        and(eq(promotionRequest.workspaceId, workspaceId), eq(promotionRequest.id, promotionId)),
      )
      .limit(1);
    if (!row) throw new NotFoundException('Pedido não encontrado');
    return row.pageId;
  }

  async requesterOf(workspaceId: string, promotionId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ requestedBy: promotionRequest.requestedBy })
      .from(promotionRequest)
      .where(
        and(eq(promotionRequest.workspaceId, workspaceId), eq(promotionRequest.id, promotionId)),
      )
      .limit(1);
    if (!row) throw new NotFoundException('Pedido não encontrado');
    return row.requestedBy;
  }

  /** Quem pediu, contando a pessoa dona do agente de IA (o `requestedBy` do agente é vazio). */
  async authorOf(workspaceId: string, promotionId: string): Promise<string | null> {
    const pageId = await this.pageOf(workspaceId, promotionId);
    return promotionAuthor(this.db, { workspaceId, pageId, promotionId });
  }

  private async decide(
    workspaceId: string,
    promotionId: string,
    actor: Actor,
    status: Exclude<PromotionStatus, 'open'>,
    comment: string | undefined,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ pageId: promotionRequest.pageId })
        .from(promotionRequest)
        .where(
          and(eq(promotionRequest.workspaceId, workspaceId), eq(promotionRequest.id, promotionId)),
        )
        .limit(1);
      if (!found) throw new NotFoundException('Pedido não encontrado');
      await tx.execute(sql`select 1 from ${page} where ${page.id} = ${found.pageId} for update`);
      // Relido depois da trava: outra pessoa pode ter decidido no meio.
      const [row] = await this.rows(eq(promotionRequest.id, promotionId), tx);
      if (!row || row.status !== 'open')
        throw conflict('promotion_closed', 'Este pedido já foi decidido ou cancelado.');
      const [request] = await this.toRequests([row], tx);
      const production = await this.productionNumber(tx, row.pageId);
      let lines: { added: number; removed: number } = { added: 0, removed: 0 };
      if (status === 'approved') {
        if (isPromotionOutdated(request!.revision.number, production?.number ?? null))
          throw conflict(
            'promotion_outdated',
            'A Produção já tem esta versão ou uma mais nova. Peça a publicação de novo.',
          );
        await tx
          .insert(productionHead)
          .values({
            pageId: row.pageId,
            workspaceId,
            revisionId: row.revisionId,
            promotionId,
          })
          .onConflictDoUpdate({
            target: productionHead.pageId,
            set: { revisionId: row.revisionId, promotionId, updatedAt: new Date() },
          });
        const diff = diffMarkdown(
          production ? await this.contentMd(production.revisionId, tx) : '',
          await this.contentMd(row.revisionId, tx),
        );
        lines = {
          added: diff.filter((line) => line.type === 'added').length,
          removed: diff.filter((line) => line.type === 'removed').length,
        };
      }
      await tx
        .update(promotionRequest)
        .set({
          status,
          decidedBy: actor.type === 'user' ? actor.id : null,
          decidedByName: actor.name,
          decidedAt: new Date(),
          decisionComment: comment || null,
        })
        .where(eq(promotionRequest.id, promotionId));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: `promotion.${status}`,
        target: { type: 'page', id: row.pageId, label: row.pageTitle },
        pageId: row.pageId,
        data: {
          promotionId,
          revisionId: row.revisionId,
          number: request!.revision.number,
          previousRevisionId: production?.revisionId ?? null,
          comment: comment || null,
          ...(status === 'approved' ? lines : {}),
        },
      });
      if (status !== 'cancelled')
        await notifyPromotionDecided(tx, status, {
          workspaceId,
          promotionId,
          pageId: row.pageId,
          actor,
          comment,
        });
    });
  }

  private async productionNumber(
    db: DbOrTx,
    pageId: string,
  ): Promise<{ revisionId: string; number: number } | null> {
    const [row] = await db
      .select({ revisionId: productionHead.revisionId, number: revision.number })
      .from(productionHead)
      .innerJoin(revision, eq(revision.id, productionHead.revisionId))
      .where(eq(productionHead.pageId, pageId))
      .limit(1);
    return row ?? null;
  }

  private async contentMd(revisionId: string, db: DbOrTx = this.db): Promise<string> {
    const [row] = await db
      .select({ contentMd: revision.contentMd })
      .from(revision)
      .where(eq(revision.id, revisionId))
      .limit(1);
    return row?.contentMd ?? '';
  }

  private rows(where: ReturnType<typeof and>, db: DbOrTx = this.db): Promise<PromotionRow[]> {
    return db
      .select({
        ...getColumns(),
        pageTitle: page.title,
        spaceId: page.spaceId,
      })
      .from(promotionRequest)
      .innerJoin(page, eq(page.id, promotionRequest.pageId))
      .where(where)
      .orderBy(desc(promotionRequest.createdAt));
  }

  private async toRequests(
    rows: PromotionRow[],
    db: DbOrTx = this.db,
  ): Promise<PromotionRequest[]> {
    const ids = rows.flatMap((row) => [
      row.revisionId,
      ...(row.baseRevisionId ? [row.baseRevisionId] : []),
    ]);
    const summaries = await this.summaries(ids, db);
    return rows.map((row) => ({
      id: row.id,
      pageId: row.pageId,
      pageTitle: row.pageTitle,
      spaceId: row.spaceId,
      status: row.status,
      message: row.message,
      revision: summaries.get(row.revisionId)!,
      base: row.baseRevisionId ? (summaries.get(row.baseRevisionId) ?? null) : null,
      requestedBy: { type: row.requestedByType, id: row.requestedBy, name: row.requestedByName },
      createdAt: row.createdAt.toISOString(),
      decidedBy: row.decidedByName ? { id: row.decidedBy, name: row.decidedByName } : null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionComment: row.decisionComment,
    }));
  }

  private async summaries(
    ids: string[],
    db: DbOrTx = this.db,
  ): Promise<Map<string, RevisionSummary>> {
    if (!ids.length) return new Map();
    const rows = await db
      .select({
        id: revision.id,
        number: revision.number,
        origin: revision.origin,
        createdAt: revision.createdAt,
        authorId: user.id,
        authorName: user.name,
      })
      .from(revision)
      .leftJoin(user, eq(user.id, revision.createdBy))
      .where(inArray(revision.id, [...new Set(ids)]));
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          number: row.number,
          origin: row.origin as RevisionOrigin,
          createdAt: row.createdAt.toISOString(),
          author: row.authorId ? { id: row.authorId, name: row.authorName ?? '' } : null,
        },
      ]),
    );
  }
}

function getColumns() {
  return {
    id: promotionRequest.id,
    workspaceId: promotionRequest.workspaceId,
    pageId: promotionRequest.pageId,
    revisionId: promotionRequest.revisionId,
    baseRevisionId: promotionRequest.baseRevisionId,
    status: promotionRequest.status,
    message: promotionRequest.message,
    requestedByType: promotionRequest.requestedByType,
    requestedBy: promotionRequest.requestedBy,
    requestedByName: promotionRequest.requestedByName,
    decidedBy: promotionRequest.decidedBy,
    decidedByName: promotionRequest.decidedByName,
    decidedAt: promotionRequest.decidedAt,
    decisionComment: promotionRequest.decisionComment,
    createdAt: promotionRequest.createdAt,
  };
}
