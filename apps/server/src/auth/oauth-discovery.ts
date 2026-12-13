import type { INestApplication } from '@nestjs/common';
import { toNodeHandler } from 'better-auth/node';
import type { Express } from 'express';
import type { Auth } from './auth.js';

/**
 * Metadados de descoberta do OAuth na raiz do domínio, onde os clientes MCP procuram:
 * RFC 9728 (`/.well-known/oauth-protected-resource/mcp`) e RFC 8414
 * (`/.well-known/oauth-authorization-server/api/auth`). Fora do prefixo `/api`, por isso
 * entram direto no Express, antes das rotas do Nest. Os plugins do Better Auth respondem.
 */
export function mountOAuthDiscovery(app: INestApplication, auth: Auth): void {
  const express = app.getHttpAdapter().getInstance() as Express;
  express.get(
    /^\/\.well-known\/oauth-(authorization-server|protected-resource)(\/.*)?$/,
    toNodeHandler(auth),
  );
}
