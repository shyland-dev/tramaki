/**
 * SSO por workspace (ADR 0026): provedores OIDC e SAML, ligados a um domínio de email verificado
 * por DNS. Quem faz login com um email desse domínio entra no workspace com o papel padrão.
 */
import { z } from 'zod';

export const SSO_PROVIDER_TYPES = ['oidc', 'saml'] as const;
export type SsoProviderType = (typeof SSO_PROVIDER_TYPES)[number];

/** Papéis que o SSO pode dar (admin e dono só por decisão de alguém do workspace). */
export const SSO_DEFAULT_ROLES = ['viewer', 'editor', 'reviewer'] as const;
export type SsoDefaultRole = (typeof SSO_DEFAULT_ROLES)[number];

/** Domínio de email, sem `@` (ex.: empresa.com.br). */
export const ssoDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Domínio inválido');

export const ssoProviderCreateSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('oidc'),
    domain: ssoDomainSchema,
    defaultRole: z.enum(SSO_DEFAULT_ROLES).default('viewer'),
    /** URL do emissor; a configuração vem de `<issuer>/.well-known/openid-configuration`. */
    issuer: z.url({ protocol: /^https$/, error: 'O emissor precisa ser uma URL https' }),
    clientId: z.string().trim().min(1).max(500),
    clientSecret: z.string().trim().min(1).max(2000),
  }),
  z.object({
    type: z.literal('saml'),
    domain: ssoDomainSchema,
    defaultRole: z.enum(SSO_DEFAULT_ROLES).default('viewer'),
    /** XML de metadados do provedor (IdP), copiado do painel dele. */
    metadata: z.string().trim().min(1).max(100_000),
  }),
]);
export type SsoProviderCreate = z.input<typeof ssoProviderCreateSchema>;

/** Provedor como a tela mostra: nada de segredo. */
export interface SsoProviderView {
  providerId: string;
  type: SsoProviderType;
  issuer: string;
  domain: string;
  domainVerified: boolean;
  defaultRole: SsoDefaultRole;
  /** O que cadastrar no provedor: redirect do OIDC, ou ACS e metadados do SAML. */
  callbackUrl: string;
  metadataUrl: string | null;
  /** Registro TXT que prova o domínio (some depois de verificado). */
  dnsRecord: { name: string; value: string } | null;
  createdAt: string;
}
