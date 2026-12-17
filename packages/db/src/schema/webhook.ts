// Avisos para fora do Tramaki (ADR 0042). `webhook_delivery` é a fila: a linha nasce na mesma transação
// do evento e sai quando o destino recebe ou as tentativas acabam.
import { boolean, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { auditEvent } from './audit.ts';
import { workspace } from './workspace.ts';

export const webhook = pgTable(
  'webhook',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['slack', 'discord', 'teams', 'custom'] }).notNull(),
    name: text('name').notNull(),
    /** Cifrado: quem tem o endereço escreve no canal. */
    url: text('url').notNull(),
    host: text('host').notNull(),
    /** Chave da assinatura, cifrada. Só no tipo `custom`. */
    secret: text('secret'),
    /** WEBHOOK_EVENTS (@tramaki/shared). */
    events: text('events').array().notNull(),
    includeRestricted: boolean('include_restricted').notNull().default(false),
    locale: text('locale').notNull(),
    lastAt: timestamp('last_at', { withTimezone: true }),
    /** WEBHOOK_ERROR_CODES (@tramaki/shared); null = a última entrega deu certo. */
    error: text('error'),
    httpStatus: integer('http_status'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('webhook_workspace_id_idx').on(table.workspaceId)],
);

export const webhookDelivery = pgTable(
  'webhook_delivery',
  {
    /** Vai no cabeçalho `webhook-id`: igual em todas as tentativas. */
    id: text('id').primaryKey(),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhook.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => auditEvent.id, { onDelete: 'cascade' }),
    attempts: integer('attempts').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('webhook_delivery_next_at_idx').on(table.nextAt),
    index('webhook_delivery_webhook_id_idx').on(table.webhookId),
  ],
);
