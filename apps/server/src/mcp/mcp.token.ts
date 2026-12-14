// Token de injeção da instância do Better Auth (o MCP valida os tokens com ela).
export const AUTH = Symbol('AUTH');

// Pedidos por minuto que cada agente (pessoa + app) pode fazer ao /mcp.
export const MCP_RATE_LIMIT = Symbol('MCP_RATE_LIMIT');
