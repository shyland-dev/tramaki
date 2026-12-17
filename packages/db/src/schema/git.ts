// Envio do Publicado para um repositório Git (ADR 0032). O destino diz para onde vai; `git_file`
// guarda o que o Tramaki colocou lá, para só mexer nos próprios arquivos.
import { sql } from 'drizzle-orm';
import { boolean, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { space } from './wiki.ts';
import { workspace } from './workspace.ts';

export const gitTarget = pgTable(
  'git_target',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** null = workspace inteiro. O destino de um space vale mais que o do workspace. */
    spaceId: text('space_id').references(() => space.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    repository: text('repository').notNull(),
    branch: text('branch').notNull(),
    directory: text('directory').notNull().default(''),
    layout: text('layout', { enum: ['directories', 'files'] }).notNull(),
    mode: text('mode', { enum: ['commit', 'pull'] }).notNull(),
    includeRestricted: boolean('include_restricted').notNull().default(false),
    status: text('status', { enum: ['pending', 'ok', 'error'] })
      .notNull()
      .default('pending'),
    /** GIT_ERROR_CODES (@tramaki/shared). */
    error: text('error'),
    errorDetail: text('error_detail'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastUrl: text('last_url'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('git_target_space_idx').on(table.spaceId),
    // No máximo um destino do workspace inteiro.
    uniqueIndex('git_target_workspace_idx')
      .on(table.workspaceId)
      .where(sql`${table.spaceId} is null`),
  ],
);

export const gitFile = pgTable(
  'git_file',
  {
    targetId: text('target_id')
      .notNull()
      .references(() => gitTarget.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    /** SHA do blob no Git, como foi enviado. */
    sha: text('sha').notNull(),
    /** Markdown de uma página; false = imagem ou anexo dela (ADR 0033). */
    page: boolean('page').notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.targetId, table.path] })],
);
