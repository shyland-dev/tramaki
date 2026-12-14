// Integrações do workspace (ADR 0019): a ligação com um provedor externo, uma por provedor.
// GitHub: `external_id` é o id da instalação do GitHub App; nenhum token fica aqui (os tokens de
// instalação são gerados na hora e vivem só na memória). Jira: `external_id` é o cloud id do site
// e `secret` guarda o refresh token do OAuth, criptografado (AES-256-GCM) com chave derivada do
// segredo do server; o access token vive só na memória.
import { pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { workspace } from './workspace.ts';

export const workspaceIntegration = pgTable(
  'workspace_integration',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    /** Conta do provedor ligada (ex.: o usuário ou a organização onde o app foi instalado). */
    account: text('account').notNull(),
    /** Refresh token criptografado (provedores OAuth); null no GitHub. */
    secret: text('secret'),
    connectedBy: text('connected_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.provider] })],
);
