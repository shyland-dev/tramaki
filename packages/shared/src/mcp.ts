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
