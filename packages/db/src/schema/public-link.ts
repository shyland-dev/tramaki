// Links públicos das páginas publicadas (ADR 0041). Existir não basta: ver PublicLinksService.
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const publicLink = pgTable(
  'public_link',
  {
    /** Um link por página. */
    pageId: text('page_id')
      .primaryKey()
      .references(() => page.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** Vai na URL. Fica legível para a tela poder mostrar o link de novo. */
    token: text('token').notNull().unique(),
    /** Nome no momento, como na auditoria. */
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('public_link_workspace_id_idx').on(table.workspaceId)],
);
