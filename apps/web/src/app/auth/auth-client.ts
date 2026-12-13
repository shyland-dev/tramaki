import { InjectionToken } from '@angular/core';
import { createAuthClient } from 'better-auth/client';
import { organizationClient } from 'better-auth/client/plugins';

// Client do Better Auth. Usa a mesma origem do app e o caminho padrão /api/auth.
// O plugin organization dá acesso a workspaces, membros e convites (ADR 0003).
export function createTramakiAuthClient() {
  return createAuthClient({ plugins: [organizationClient()] });
}

export type TramakiAuthClient = ReturnType<typeof createTramakiAuthClient>;

export const AUTH_CLIENT = new InjectionToken<TramakiAuthClient>('AUTH_CLIENT', {
  providedIn: 'root',
  factory: createTramakiAuthClient,
});
