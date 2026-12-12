import { InjectionToken } from '@angular/core';
import { createAuthClient } from 'better-auth/client';

// Client do Better Auth. Usa a mesma origem do app e o caminho padrão /api/auth.
export function createTramakiAuthClient() {
  return createAuthClient();
}

export type TramakiAuthClient = ReturnType<typeof createTramakiAuthClient>;

export const AUTH_CLIENT = new InjectionToken<TramakiAuthClient>('AUTH_CLIENT', {
  providedIn: 'root',
  factory: createTramakiAuthClient,
});
