import { z } from 'zod';
import type { Locale } from './locale.ts';

// Scopes que clientes MCP (agentes de IA) podem pedir (ARCHITECTURE, seção 5). Regra 3: não
// existe scope para aprovar promoção nem para editar a Produção.
export const MCP_SCOPES = {
  'wiki:read': 'Ler rascunhos e páginas publicadas, o mapa e a busca dos seus workspaces',
  'wiki:draft': 'Criar e editar rascunhos',
  'promotion:request': 'Enviar rascunhos para aprovação (uma pessoa revisa antes de publicar)',
} as const;

export type McpScope = keyof typeof MCP_SCOPES;

/** Scopes do OIDC que o consentimento também mostra. */
export const OIDC_SCOPES = {
  openid: 'Saber quem você é',
  profile: 'Ver seu nome e foto',
  email: 'Ver seu email',
  offline_access: 'Continuar conectado sem pedir login de novo',
} as const;

/** O que cada scope permite, em cada idioma (consentimento e apps conectados no web). */
export const SCOPE_DESCRIPTIONS_BY_LOCALE: Record<
  Locale,
  Record<keyof typeof MCP_SCOPES | keyof typeof OIDC_SCOPES, string>
> = {
  'pt-BR': { ...MCP_SCOPES, ...OIDC_SCOPES },
  en: {
    'wiki:read': 'Read drafts and published pages, the map and search of your workspaces',
    'wiki:draft': 'Create and edit drafts',
    'promotion:request': 'Send drafts for approval (a person reviews before publishing)',
    openid: 'Know who you are',
    profile: 'See your name and photo',
    email: 'See your email',
    offline_access: 'Stay connected without signing in again',
  },
};

/** Caminho do endpoint MCP, relativo à URL pública. */
export const MCP_PATH = '/mcp';

/** App (agente de IA) que a pessoa autorizou, na tela "Conectar agentes". */
export interface ConnectedApp {
  clientId: string;
  name: string;
  /** Site do app, quando o documento do cliente (CIMD) informa. */
  uri: string | null;
  scopes: string[];
  connectedAt: string;
}

export interface ConnectedApps {
  /** URL do endpoint MCP; `null` quando o MCP está desligado (sem HTTPS). */
  mcpUrl: string | null;
  apps: ConnectedApp[];
}

// O client_id de um app CIMD é uma URL: na revogação ele vai na query, não no caminho.
export const revokeAppQuerySchema = z.object({ clientId: z.string().min(1).max(2048) });
