// Sessões colaborativas (ADR 0008). Uma sessão aberta por página; o estado Yjs fica em `ydoc`, gravado
// pelo collab. A sessão mais recente da página é o rascunho do Staging: a próxima continua dela.
// Fechar não gera revisão; a revisão nasce no pedido de promoção para Produção.
import { sql } from 'drizzle-orm';
import {
  customType,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { revision, type BlameData } from './revision.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

export const sessionStatus = pgEnum('collab_session_status', ['open', 'finalized', 'abandoned']);

export const collabSession = pgTable(
  'collab_session',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    status: sessionStatus('status').notNull().default('open'),
    baseRevisionId: text('base_revision_id').references(() => revision.id, {
      onDelete: 'set null',
    }),
    /** Estado Yjs completo (`Y.encodeStateAsUpdate`); null até a primeira gravação do collab. */
    ydoc: bytea('ydoc'),
    /** Quem editou, do mais antigo ao mais recente. Gravado pelo collab. */
    editorIds: jsonb('editor_ids').$type<string[]>().notNull().default([]),
    /** Markdown no início da sessão: base do diff do que a sessão mudou (auditoria). */
    startMd: text('start_md').notNull().default(''),
    /** Documento atual (JSON do ProseMirror e Markdown), gravado pelo collab junto com o Yjs. */
    contentJson: jsonb('content_json'),
    contentMd: text('content_md'),
    /** Autoria do rascunho (ADR 0029), gravada pelo collab junto com o documento. */
    blame: jsonb('blame').$type<BlameData>(),
    revisionId: text('revision_id').references(() => revision.id, { onDelete: 'set null' }),
    startedBy: text('started_by').references(() => user.id, { onDelete: 'set null' }),
    finalizedBy: text('finalized_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
  },
  (table) => [
    // No máximo uma sessão aberta por página.
    uniqueIndex('collab_session_open_page_idx')
      .on(table.pageId)
      .where(sql`${table.status} = 'open'`),
    index('collab_session_workspace_id_idx').on(table.workspaceId),
  ],
);
