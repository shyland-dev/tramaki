import { randomUUID } from 'node:crypto';
import { schema, type Db } from '@tramaki/db';
import type { AuditAction } from '@tramaki/shared';
import { publishChange, publishPageChange } from '../events/workspace-events.js';
import { enqueueWebhooks } from '../webhooks/webhook-queue.js';

/** Banco ou transação: o evento entra junto com a mudança quando há transação. */
export type DbOrTx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/** Ações que mudam o texto ou o título de uma página (reindexar na busca semântica). */
const PAGE_CONTENT_ACTIONS = new Set<AuditAction>([
  'page.created',
  'page.updated',
  'page.deleted',
  'revision.created',
  'session.finalized',
  'promotion.approved',
]);

export interface Actor {
  type: 'user' | 'agent' | 'system';
  id: string | null;
  name: string;
}

export interface AuditInput {
  workspaceId: string;
  actor: Actor;
  action: AuditAction;
  target: { type: string; id: string | null; label: string };
  pageId?: string | null;
  data?: Record<string, unknown>;
}

/** Ator a partir do usuário da sessão. */
export const userActor = (user: { id: string; name: string }): Actor => ({
  type: 'user',
  id: user.id,
  name: user.name,
});

/** Grava um evento de auditoria (append-only). Usado pelo server e pelos hooks do Better Auth. */
export async function recordAudit(db: DbOrTx, input: AuditInput): Promise<void> {
  const id = randomUUID();
  await db.insert(schema.auditEvent).values({
    id,
    workspaceId: input.workspaceId,
    actorType: input.actor.type,
    actorId: input.actor.id,
    actorName: input.actor.name,
    action: input.action,
    targetType: input.target.type,
    targetId: input.target.id,
    targetLabel: input.target.label,
    pageId: input.pageId ?? null,
    data: input.data ?? {},
  });
  await enqueueWebhooks(db, { id, workspaceId: input.workspaceId, action: input.action });
  // Avisa as telas abertas (SSE, #162). Tudo que muda o workspace passa por aqui.
  publishChange(input.workspaceId, input.action);
  if (input.pageId && PAGE_CONTENT_ACTIONS.has(input.action))
    publishPageChange(input.workspaceId, input.pageId);
}
