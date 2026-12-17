import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, schema, type Db } from '@tramaki/db';
import {
  can,
  diffMarkdown,
  type CollabSession,
  type SessionAccess,
  type SessionClosed,
  type SessionDiff,
  type SessionStatus,
  type StagingDraft,
} from '@tramaki/shared';
import { documentToYUpdate, toMarkdown, yUpdatesToDocument } from '@tramaki/shared/editor';
import { recordAudit, type Actor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { notifyMentions } from '../notifications/notifications.js';
import { WikiService } from '../pages/wiki.service.js';
import { stagingBlame } from '../revisions/blame.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';

const { collabSession, user } = schema;

const columns = {
  id: collabSession.id,
  workspaceId: collabSession.workspaceId,
  pageId: collabSession.pageId,
  status: collabSession.status,
  baseRevisionId: collabSession.baseRevisionId,
  createdAt: collabSession.createdAt,
  startedById: user.id,
  startedByName: user.name,
};

type Row = {
  id: string;
  pageId: string;
  status: SessionStatus;
  baseRevisionId: string | null;
  createdAt: Date;
  startedById: string | null;
  startedByName: string | null;
};

function toSession(row: Row): CollabSession {
  return {
    id: row.id,
    pageId: row.pageId,
    status: row.status,
    baseRevisionId: row.baseRevisionId,
    createdAt: row.createdAt.toISOString(),
    startedBy: row.startedById ? { id: row.startedById, name: row.startedByName ?? '' } : null,
  };
}

/**
 * Sessões colaborativas (ADR 0008): no máximo uma aberta por página. Abrem quando alguém que edita abre a
 * página e fecham quando todos saem. O collab (Hocuspocus) guarda o Yjs e o documento; a sessão mais
 * recente é o rascunho do Staging. A revisão imutável nasce no pedido de promoção, não aqui.
 */
@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
    private readonly revisions: RevisionsService,
    private readonly access: WorkspaceAccess,
  ) {}

  /** Sessão aberta da página, ou null. */
  async current(workspaceId: string, pageId: string): Promise<CollabSession | null> {
    await this.wiki.getPage(workspaceId, pageId);
    const [row] = await this.db
      .select(columns)
      .from(collabSession)
      .leftJoin(user, eq(user.id, collabSession.startedBy))
      .where(
        and(
          eq(collabSession.workspaceId, workspaceId),
          eq(collabSession.pageId, pageId),
          eq(collabSession.status, 'open'),
        ),
      )
      .limit(1);
    return row ? toSession(row) : null;
  }

  /**
   * Abre a sessão da página (ou devolve a que já está aberta: todo mundo entra na mesma). Continua do
   * rascunho (sessão anterior) ou da revisão mais recente, o que for mais novo.
   */
  async start(
    workspaceId: string,
    pageId: string,
    actor: Actor,
  ): Promise<{ session: CollabSession; created: boolean }> {
    const existing = await this.current(workspaceId, pageId);
    if (existing) return { session: existing, created: false };
    const page = await this.wiki.getPage(workspaceId, pageId);
    const [previous] = await this.db
      .select({
        ydoc: collabSession.ydoc,
        contentMd: collabSession.contentMd,
        updatedAt: collabSession.updatedAt,
      })
      .from(collabSession)
      .where(and(eq(collabSession.pageId, pageId), eq(collabSession.workspaceId, workspaceId)))
      .orderBy(desc(collabSession.createdAt))
      .limit(1);
    const head = await this.revisions.get(workspaceId, pageId, null);
    const fromDraft =
      previous?.ydoc && (!head || previous.updatedAt.getTime() >= Date.parse(head.createdAt));
    const ydoc = fromDraft ? previous.ydoc : head ? documentToYUpdate(head.content) : null;
    const startMd = (fromDraft ? previous.contentMd : head?.contentMd) ?? '';
    // A sessão continua com a autoria do texto de onde parte (ADR 0029).
    const authored = ydoc ? await stagingBlame(this.db, pageId) : null;
    const id = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(collabSession).values({
          id,
          workspaceId,
          pageId,
          baseRevisionId: head?.id ?? null,
          // O estado inicial já nasce aqui: o collab só carrega o que está no banco.
          ydoc,
          startMd,
          contentMd: startMd,
          blame: authored?.blame ?? null,
          startedBy: actor.id,
        });
        await recordAudit(tx, {
          workspaceId,
          actor,
          action: 'session.started',
          target: { type: 'page', id: pageId, label: page.title },
          pageId,
          data: { sessionId: id },
        });
      });
    } catch (error) {
      // Duas pessoas abriram ao mesmo tempo: o índice único deixou passar só uma; entra na dela.
      const concurrent = await this.current(workspaceId, pageId);
      if (concurrent) return { session: concurrent, created: false };
      throw error;
    }
    return { session: (await this.current(workspaceId, pageId))!, created: true };
  }

  /** Rascunho do Staging: a sessão mais recente da página (null se nunca houve sessão). */
  async draft(workspaceId: string, pageId: string): Promise<StagingDraft | null> {
    const [row] = await this.db
      .select({
        id: collabSession.id,
        status: collabSession.status,
        contentJson: collabSession.contentJson,
        contentMd: collabSession.contentMd,
        ydoc: collabSession.ydoc,
        updatedAt: collabSession.updatedAt,
        editorIds: collabSession.editorIds,
      })
      .from(collabSession)
      .where(and(eq(collabSession.pageId, pageId), eq(collabSession.workspaceId, workspaceId)))
      .orderBy(desc(collabSession.createdAt))
      .limit(1);
    if (!row?.ydoc) return null;
    const content =
      (row.contentJson as Record<string, unknown> | null) ?? yUpdatesToDocument([row.ydoc]);
    return {
      sessionId: row.id,
      status: row.status,
      content,
      contentMd: row.contentMd ?? toMarkdown(content),
      updatedAt: row.updatedAt.toISOString(),
      editors: await this.people(row.editorIds),
    };
  }

  /** Página da sessão (404 se a sessão não é deste workspace). */
  async pageOf(workspaceId: string, sessionId: string): Promise<string> {
    const [row] = await this.db
      .select({ pageId: collabSession.pageId })
      .from(collabSession)
      .where(and(eq(collabSession.id, sessionId), eq(collabSession.workspaceId, workspaceId)))
      .limit(1);
    if (!row) throw new NotFoundException('Sessão não encontrada');
    return row.pageId;
  }

  /** Diff do que a sessão mudou (Markdown do início × atual). */
  async diff(workspaceId: string, sessionId: string): Promise<SessionDiff> {
    const [row] = await this.db
      .select({ startMd: collabSession.startMd, contentMd: collabSession.contentMd })
      .from(collabSession)
      .where(and(eq(collabSession.id, sessionId), eq(collabSession.workspaceId, workspaceId)))
      .limit(1);
    if (!row) throw new NotFoundException('Sessão não encontrada');
    const lines = diffMarkdown(row.startMd, row.contentMd ?? row.startMd);
    return {
      lines,
      added: lines.filter((line) => line.type === 'added').length,
      removed: lines.filter((line) => line.type === 'removed').length,
    };
  }

  /**
   * Usado pelo collab ao conectar: a sessão precisa estar aberta e a pessoa ser membro com leitura.
   * Sem `staging:write`, entra só para ver (readOnly).
   */
  async accessFor(sessionId: string, person: { id: string; name: string }): Promise<SessionAccess> {
    const [row] = await this.db
      .select({
        workspaceId: collabSession.workspaceId,
        pageId: collabSession.pageId,
        status: collabSession.status,
      })
      .from(collabSession)
      .where(eq(collabSession.id, sessionId))
      .limit(1);
    const grant = row ? await this.access.grantOf(person.id, row.workspaceId) : null;
    if (!row || !grant?.permissions.includes('staging:read'))
      throw new NotFoundException('Sessão não encontrada');
    // Space restrito sem a pessoa (ADR 0025): 404, como se a sessão não existisse.
    await this.access.requirePage(person.id, row.workspaceId, row.pageId, 'staging:read');
    if (row.status !== 'open') throw new ConflictException('A sessão já foi encerrada');
    await this.wiki.getPage(row.workspaceId, row.pageId);
    return {
      sessionId,
      workspaceId: row.workspaceId,
      pageId: row.pageId,
      user: { id: person.id, name: person.name },
      readOnly: !can(grant.role, 'staging:write'),
    };
  }

  /**
   * Fecha a sessão quando a última pessoa sai (chamado pelo collab). Não gera revisão: o conteúdo já
   * está salvo como rascunho. Registra na auditoria quem editou e quanto mudou. Idempotente.
   */
  async close(sessionId: string): Promise<SessionClosed> {
    const [claimed] = await this.db
      .update(collabSession)
      .set({ status: 'finalized', finalizedAt: new Date() })
      .where(and(eq(collabSession.id, sessionId), eq(collabSession.status, 'open')))
      .returning({
        workspaceId: collabSession.workspaceId,
        pageId: collabSession.pageId,
        editorIds: collabSession.editorIds,
        startMd: collabSession.startMd,
        contentMd: collabSession.contentMd,
        contentJson: collabSession.contentJson,
      });
    if (!claimed) return { changed: false };
    const { workspaceId, pageId } = claimed;
    const lines = diffMarkdown(claimed.startMd, claimed.contentMd ?? claimed.startMd);
    const added = lines.filter((line) => line.type === 'added').length;
    const removed = lines.filter((line) => line.type === 'removed').length;
    const changed = added + removed > 0;
    const editors = await this.people(claimed.editorIds);
    const page = await this.wiki.getPage(workspaceId, pageId).catch(() => null);
    // Links do rascunho já valem para "Mencionada em" e para o índice, sem esperar a publicação.
    if (changed && claimed.contentJson && page) {
      await this.revisions.syncLinks(workspaceId, pageId, claimed.contentJson);
      await notifyMentions(this.db, {
        workspaceId,
        pageId,
        content: claimed.contentJson,
        previousMd: claimed.startMd,
        authors: editors,
      });
    }
    await recordAudit(this.db, {
      workspaceId,
      actor: { type: 'system', id: null, name: 'Sessão ao vivo' },
      action: 'session.finalized',
      target: { type: 'page', id: pageId, label: page?.title ?? '' },
      pageId,
      data: { sessionId, changed, added, removed, editors: editors.map((editor) => editor.name) },
    });
    return { changed };
  }

  /** Pessoas pelos ids, na mesma ordem (quem foi excluído some). */
  private async people(ids: string[]): Promise<{ id: string; name: string }[]> {
    if (!ids.length) return [];
    const rows = await this.db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, ids));
    return ids.flatMap((id) => rows.filter((row) => row.id === id));
  }
}
