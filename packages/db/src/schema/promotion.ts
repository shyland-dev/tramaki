// Promoção Staging → Produção (regra 1). O pedido aponta para uma revisão imutável do Staging; só um
// reviewer/admin/owner aprova, e a aprovação troca o ProductionHead da página numa transação única.
import { sql } from 'drizzle-orm';
import { index, pgEnum, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { revision } from './revision.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const promotionStatus = pgEnum('promotion_status', [
  'open',
  'approved',
  'rejected',
  'cancelled',
]);

export const promotionRequest = pgTable(
  'promotion_request',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    /** Revisão de Staging que vai para a Produção. */
    revisionId: text('revision_id')
      .notNull()
      .references(() => revision.id, { onDelete: 'cascade' }),
    /** Revisão que estava na Produção quando o pedido foi aberto (null = página ainda não publicada). */
    baseRevisionId: text('base_revision_id').references(() => revision.id, {
      onDelete: 'cascade',
    }),
    status: promotionStatus('status').notNull().default('open'),
    message: text('message'),
    /** Quem pediu: usuário ou agente (MCP). O nome fica gravado como era no momento. */
    requestedByType: text('requested_by_type', { enum: ['user', 'agent'] }).notNull(),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    requestedByName: text('requested_by_name').notNull(),
    decidedBy: text('decided_by').references(() => user.id, { onDelete: 'set null' }),
    decidedByName: text('decided_by_name'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionComment: text('decision_comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // No máximo um pedido aberto por página: um pedido novo substitui o anterior.
    uniqueIndex('promotion_request_open_page_idx')
      .on(table.pageId)
      .where(sql`${table.status} = 'open'`),
    index('promotion_request_workspace_status_idx').on(table.workspaceId, table.status),
  ],
);

/** ProductionHead: a revisão publicada de cada página. Só muda pela aprovação de um pedido. */
export const productionHead = pgTable(
  'production_head',
  {
    pageId: text('page_id')
      .primaryKey()
      .references(() => page.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    revisionId: text('revision_id')
      .notNull()
      .references(() => revision.id, { onDelete: 'cascade' }),
    promotionId: text('promotion_id')
      .notNull()
      .references(() => promotionRequest.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('production_head_workspace_id_idx').on(table.workspaceId)],
);
