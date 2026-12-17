import { randomUUID } from 'node:crypto';
import { and, arrayContains, eq, schema } from '@tramaki/db';
import type { AuditAction, WebhookEvent } from '@tramaki/shared';
import type { DbOrTx } from '../audit/audit.js';

/** Ações da auditoria que viram aviso externo (ADR 0042). */
export const WEBHOOK_ACTIONS: Partial<Record<AuditAction, WebhookEvent>> = {
  'promotion.approved': 'page.published',
  'promotion.requested': 'publication.requested',
};

/** Põe na fila, na transação do evento: o que foi desfeito não avisa, e o que foi gravado não se perde. */
export async function enqueueWebhooks(
  db: DbOrTx,
  { id, workspaceId, action }: { id: string; workspaceId: string; action: AuditAction },
): Promise<void> {
  const event = WEBHOOK_ACTIONS[action];
  if (!event) return;
  const { webhook, webhookDelivery } = schema;
  const rows = await db
    .select({ webhookId: webhook.id })
    .from(webhook)
    .where(and(eq(webhook.workspaceId, workspaceId), arrayContains(webhook.events, [event])));
  if (rows.length)
    await db
      .insert(webhookDelivery)
      .values(rows.map((row) => ({ id: randomUUID(), workspaceId, eventId: id, ...row })));
}
