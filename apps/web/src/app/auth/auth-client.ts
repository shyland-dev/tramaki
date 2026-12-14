import { InjectionToken } from '@angular/core';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { createAuthClient } from 'better-auth/client';
import { organizationClient } from 'better-auth/client/plugins';

// Client do Better Auth. Usa a mesma origem do app e o caminho padrão /api/auth.
// O plugin organization dá acesso a workspaces, membros e convites (ADR 0003). O oauthProvider
// manda a query assinada do fluxo OAuth (agentes MCP) junto do login, para o server retomar o fluxo.
export function createTramakiAuthClient() {
  return createAuthClient({ plugins: [organizationClient(), oauthProviderClient()] });
}

export type TramakiAuthClient = ReturnType<typeof createTramakiAuthClient>;

export const AUTH_CLIENT = new InjectionToken<TramakiAuthClient>('AUTH_CLIENT', {
  providedIn: 'root',
  factory: createTramakiAuthClient,
});
