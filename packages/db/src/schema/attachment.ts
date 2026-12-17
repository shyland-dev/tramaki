// Imagens e anexos das páginas (ADR 0033). O conteúdo fica no banco: entra no mesmo backup, sem volume
// à parte. Consultas de lista nunca leem a coluna `data`.
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { bytea } from './bytea.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const attachment = pgTable(
  'attachment',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** Página onde foi enviado: quem vê o space dela pode abrir o anexo. */
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** MIME conferido pelo conteúdo nas imagens. */
    type: text('type').notNull(),
    size: integer('size').notNull(),
    /** SHA-1 que o Git dá ao conteúdo: ETag e comparação com o repositório (ADR 0032). */
    blobSha: text('blob_sha').notNull(),
    data: bytea('data').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('attachment_workspace_id_idx').on(table.workspaceId),
    index('attachment_page_id_idx').on(table.pageId),
  ],
);
