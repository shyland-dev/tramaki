// Links entre páginas (issue #39). Tabela derivada: refeita a cada revisão nova da página de origem,
// a partir dos nós `pageLink` do documento. Alimenta os backlinks e o índice global para agentes.
import { index, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const pageLink = pgTable(
  'page_link',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    sourcePageId: text('source_page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    targetPageId: text('target_page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.sourcePageId, table.targetPageId] }),
    index('page_link_target_idx').on(table.targetPageId),
  ],
);
