// Provedores de SSO (OIDC/SAML) por workspace: tabela do plugin sso do Better Auth (ADR 0026).
// Os nomes das propriedades seguem o plugin; organizationId vira workspaceId, como no organization.
import { boolean, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { workspace } from './workspace.ts';

export const ssoProvider = pgTable(
  'sso_provider',
  {
    id: text('id').primaryKey(),
    /** Identificador usado nas URLs de callback (/api/auth/sso/callback/:providerId). */
    providerId: text('provider_id').notNull().unique(),
    issuer: text('issuer').notNull(),
    /** Domínio do email (ex.: empresa.com.br): o login por SSO e a entrada automática usam ele. */
    domain: text('domain').notNull(),
    domainVerified: boolean('domain_verified').notNull().default(false),
    /** JSON do plugin (inclui o client secret do OIDC). */
    oidcConfig: text('oidc_config'),
    samlConfig: text('saml_config'),
    /** Quem cadastrou. */
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** Papel de quem entra no workspace pelo domínio (viewer, editor ou reviewer). */
    defaultRole: text('default_role').notNull().default('viewer'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sso_provider_workspace_idx').on(table.workspaceId),
    index('sso_provider_domain_idx').on(table.domain),
  ],
);
