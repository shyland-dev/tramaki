// Responsável e prazo de revisão das páginas (ADR 0039).
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const pageReview = pgTable(
  'page_review',
  {
    pageId: text('page_id')
      .primaryKey()
      .references(() => page.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').references(() => user.id, { onDelete: 'set null' }),
    /** Intervalo em meses; null = só o responsável, sem prazo. */
    months: integer('months'),
    dueAt: timestamp('due_at', { withTimezone: true }),
    /** Aviso deste vencimento já enviado. */
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    /** Nome no momento, como na auditoria. */
    reviewedBy: text('reviewed_by'),
  },
  (table) => [
    index('page_review_workspace_id_idx').on(table.workspaceId),
    index('page_review_due_at_idx').on(table.dueAt),
  ],
);
