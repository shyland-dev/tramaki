// O que cada pessoa marcou e abriu (ADR 0040): favoritas, seguidas e recentes. Só ela vê.
import { boolean, index, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const pageMark = pgTable(
  'page_mark',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    favorite: boolean('favorite').notNull().default(false),
    following: boolean('following').notNull().default(false),
    /** Última vez que a pessoa abriu a página. */
    openedAt: timestamp('opened_at', { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.pageId] }),
    index('page_mark_workspace_user_idx').on(table.workspaceId, table.userId),
    index('page_mark_page_id_idx').on(table.pageId),
  ],
);
