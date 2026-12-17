// Modelos de página do workspace (ADR 0038): cópia do rascunho de uma página, sem ligação com ela.
import { jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { workspace } from './workspace.ts';

export const pageTemplate = pgTable(
  'page_template',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Documento do editor, sem imagens nem anexos. */
    content: jsonb('content').$type<Record<string, unknown>>().notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('page_template_workspace_name_idx').on(table.workspaceId, table.name)],
);
