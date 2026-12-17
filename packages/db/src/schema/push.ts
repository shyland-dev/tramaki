// Avisos no aparelho com o app fechado (ADR 0037). É da conta da pessoa, como as sessões: sem workspace_id.
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { session, user } from './auth.ts';

export const pushSubscription = pgTable(
  'push_subscription',
  {
    /** Endereço do aparelho no serviço de push do navegador. */
    endpoint: text('endpoint').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Sair, trocar a senha ou bloquear a conta apaga a sessão, e os avisos param junto. */
    sessionId: text('session_id')
      .notNull()
      .references(() => session.id, { onDelete: 'cascade' }),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    locale: text('locale').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('push_subscription_user_idx').on(table.userId),
    index('push_subscription_session_idx').on(table.sessionId),
  ],
);
