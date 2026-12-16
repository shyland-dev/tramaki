// Revisões de Staging. Append-only (regra 4): nada de UPDATE/DELETE; um trigger no banco garante isso.
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

/** Formato compacto da autoria: o mesmo `Blame` de `@tramaki/shared` (este pacote não depende dele). */
export interface BlameData {
  stamps: {
    type: 'user' | 'agent' | 'system' | 'unknown';
    id: string | null;
    name: string;
    at: string | null;
  }[];
  runs: number[];
}

export const revisionOrigin = pgEnum('revision_origin', ['session', 'manual', 'mcp', 'import']);

export const revision = pgTable(
  'revision',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    /** Número sequencial por página (1, 2, 3...). */
    number: integer('number').notNull(),
    origin: revisionOrigin('origin').notNull(),
    contentJson: jsonb('content_json').notNull(),
    contentMd: text('content_md').notNull(),
    /** Autoria do texto (ADR 0029), gravada junto; null nas revisões de antes dela. */
    blame: jsonb('blame').$type<BlameData>(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('revision_page_number_idx').on(table.pageId, table.number),
    index('revision_workspace_id_idx').on(table.workspaceId),
  ],
);
