import { z } from 'zod';

// Scopes que clientes MCP (agentes de IA) podem pedir (ARCHITECTURE, seção 5). Regra 3: não
// existe scope para aprovar promoção nem para editar a Produção.
export const MCP_SCOPES = {
  'wiki:read': 'Ler páginas do Staging e da Produção, o mapa e a busca dos seus workspaces',
  'wiki:draft': 'Criar e editar rascunhos no Staging',
  'promotion:request': 'Pedir a publicação de um rascunho na Produção (uma pessoa revisa)',
} as const;

export type McpScope = keyof typeof MCP_SCOPES;

/** Scopes do OIDC que o consentimento também mostra. */
export const OIDC_SCOPES = {
  openid: 'Saber quem você é',
  profile: 'Ver seu nome e foto',
  email: 'Ver seu email',
  offline_access: 'Continuar conectado sem pedir login de novo',
} as const;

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
