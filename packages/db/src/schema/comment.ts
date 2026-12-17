// Comentários das páginas (ADR 0036). Ficam fora do documento: comentar não cria revisão nem muda o texto.
import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

/** O mesmo `CommentAnchor` de `@tramaki/shared` (este pacote não depende dele). */
export interface StoredAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  start: number;
}

export const commentThread = pgTable(
  'comment_thread',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    /** Trecho citado e o que havia em volta; null = comentário da página inteira. */
    anchor: jsonb('anchor').$type<StoredAnchor>(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    /** Nome no momento, como na auditoria. */
    resolvedBy: text('resolved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('comment_thread_workspace_id_idx').on(table.workspaceId),
    index('comment_thread_page_id_idx').on(table.pageId, table.createdAt),
  ],
);

export const comment = pgTable(
  'comment',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    threadId: text('thread_id')
      .notNull()
      .references(() => commentThread.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('comment_workspace_id_idx').on(table.workspaceId),
    index('comment_thread_created_idx').on(table.threadId, table.createdAt),
  ],
);
