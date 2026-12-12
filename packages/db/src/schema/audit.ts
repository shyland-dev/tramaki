// Log de auditoria do workspace: quem fez o quê, quando e em quê. Append-only, como as revisões.
import { index, jsonb, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

export const auditActorType = pgEnum('audit_actor_type', ['user', 'agent', 'system']);

export const auditEvent = pgTable(
  'audit_event',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    actorType: auditActorType('actor_type').notNull(),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    /** Nome do ator no momento do evento (continua legível se a conta for apagada). */
    actorName: text('actor_name').notNull(),
    /** Ex.: `page.created`, `revision.created`, `member.role_changed`. */
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    /** Nome do alvo no momento do evento (título da página, email do convite...). */
    targetLabel: text('target_label').notNull(),
    /** Página relacionada, para a atividade da página. */
    pageId: text('page_id').references(() => page.id, { onDelete: 'set null' }),
    /** Detalhes do evento (antes e depois, número da revisão, linhas do diff...). */
    data: jsonb('data').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_event_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('audit_event_page_created_idx').on(table.pageId, table.createdAt),
  ],
);
