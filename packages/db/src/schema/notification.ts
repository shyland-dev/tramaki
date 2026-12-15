// Notificações dentro do app (ADR 0028): uma linha por pessoa, sempre ligada a um workspace.
import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { workspace } from './workspace.ts';

export const notification = pgTable(
  'notification',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Ex.: `workspace.invitation`, `promotion.requested`, `page.mention` (NOTIFICATION_TYPES). */
    type: text('type').notNull(),
    /** Convite, pedido de publicação ou página: uma notificação por pessoa, tipo e referência. */
    refId: text('ref_id').notNull(),
    /** Nomes no momento do aviso (workspace, quem convidou, título...): sem conteúdo de página. */
    data: jsonb('data').notNull().default({}),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_user_type_ref_idx').on(table.userId, table.type, table.refId),
    index('notification_user_created_idx').on(table.userId, table.createdAt),
  ],
);
