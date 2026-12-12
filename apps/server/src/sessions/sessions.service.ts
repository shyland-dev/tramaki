import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, schema, type Db } from '@tramaki/db';
import {
  can,
  type CollabSession,
  type SessionAccess,
  type SessionFinalized,
  type SessionStatus,
} from '@tramaki/shared';
import { documentToYUpdate, toMarkdown, yUpdatesToDocument } from '@tramaki/shared/editor';
import { recordAudit, type Actor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { WikiService } from '../pages/wiki.service.js';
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
 * Sessões colaborativas: no máximo uma aberta por página. O collab (Hocuspocus) guarda o estado Yjs;
 * o server decide quem entra e, ao finalizar, transforma o Yjs em revisão `origin=session`.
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

  /** Abre a sessão da página (ou devolve a que já está aberta: todo mundo entra na mesma). */
  async start(
    workspaceId: string,
    pageId: string,
    actor: Actor,
  ): Promise<{ session: CollabSession; created: boolean }> {
    const existing = await this.current(workspaceId, pageId);
    if (existing) return { session: existing, created: false };
    const page = await this.wiki.getPage(workspaceId, pageId);
    const head = await this.revisions.get(workspaceId, pageId, null);
    const id = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(collabSession).values({
          id,
          workspaceId,
          pageId,
          baseRevisionId: head?.id ?? null,
          // O estado inicial já nasce aqui, para o collab e o finalizar partirem do mesmo Yjs.
          ydoc: head ? documentToYUpdate(head.content) : null,
          startedBy: actor.id,
        });
        await recordAudit(tx, {
          workspaceId,
          actor,
          action: 'session.started',
          target: { type: 'page', id: pageId, label: page.title },
          pageId,
          data: { sessionId: id, baseRevisionNumber: head?.number ?? null },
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
    const role = row ? await this.access.roleOf(person.id, row.workspaceId) : null;
    if (!row || !role || !can(role, 'staging:read'))
      throw new NotFoundException('Sessão não encontrada');
    if (row.status !== 'open') throw new ConflictException('A sessão já foi finalizada');
    await this.wiki.getPage(row.workspaceId, row.pageId);
    return {
      sessionId,
      workspaceId: row.workspaceId,
      pageId: row.pageId,
      user: { id: person.id, name: person.name },
      readOnly: !can(role, 'staging:write'),
    };
  }

  /**
   * Fecha a sessão e gera a revisão. Junta o Yjs salvo pelo collab com o de quem finaliza (o merge do
   * Yjs não duplica nada), para não perder as últimas teclas que o collab ainda não gravou.
   * Sem mudança em relação à revisão mais recente, fecha sem criar revisão.
   */
  async finalize(
    workspaceId: string,
    sessionId: string,
    actor: Actor,
    clientUpdate: Uint8Array,
  ): Promise<SessionFinalized> {
    // Reserva a sessão: só uma finalização passa, e o collab para de gravar (só grava sessão aberta).
    const [claimed] = await this.db
      .update(collabSession)
      .set({ status: 'finalized', finalizedBy: actor.id, finalizedAt: new Date() })
      .where(
        and(
          eq(collabSession.id, sessionId),
          eq(collabSession.workspaceId, workspaceId),
          eq(collabSession.status, 'open'),
        ),
      )
      .returning({ pageId: collabSession.pageId, ydoc: collabSession.ydoc });
    if (!claimed) {
      const [exists] = await this.db
        .select({ id: collabSession.id })
        .from(collabSession)
        .where(and(eq(collabSession.id, sessionId), eq(collabSession.workspaceId, workspaceId)));
      if (!exists) throw new NotFoundException('Sessão não encontrada');
      throw new ConflictException('A sessão já foi finalizada');
    }

    const { pageId } = claimed;
    let revision: SessionFinalized['revision'] = null;
    try {
      const content = yUpdatesToDocument(
        claimed.ydoc ? [claimed.ydoc, clientUpdate] : [clientUpdate],
      );
      const head = await this.revisions.get(workspaceId, pageId, null);
      if (!head || head.contentMd !== toMarkdown(content)) {
        const created = await this.revisions.create({
          workspaceId,
          pageId,
          actor,
          origin: 'session',
          content,
          baseRevisionId: head?.id ?? null,
        });
        revision = { id: created.id, number: created.number };
      }
    } catch (error) {
      // Nada de sessão fechada sem revisão: devolve para aberta e a pessoa tenta de novo.
      await this.db
        .update(collabSession)
        .set({ status: 'open', finalizedBy: null, finalizedAt: null })
        .where(eq(collabSession.id, sessionId));
      throw error;
    }

    const page = await this.wiki.getPage(workspaceId, pageId);
    await this.db.transaction(async (tx) => {
      await tx
        .update(collabSession)
        .set({ revisionId: revision?.id ?? null, updatedAt: new Date() })
        .where(eq(collabSession.id, sessionId));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'session.finalized',
        target: { type: 'page', id: pageId, label: page.title },
        pageId,
        data: {
          sessionId,
          revisionId: revision?.id ?? null,
          revisionNumber: revision?.number ?? null,
        },
      });
    });
    const [row] = await this.db
      .select(columns)
      .from(collabSession)
      .leftJoin(user, eq(user.id, collabSession.startedBy))
      .where(eq(collabSession.id, sessionId));
    return { session: toSession(row!), revision };
  }
}
