import type { TramakiAuthClient } from './auth-client';

type Result = { data: unknown; error: { code?: string; status?: number } | null };

/** Client falso do Better Auth para testes: cada método devolve o que o teste definir. */
export function fakeAuthClient(
  overrides: {
    session?: { user: { id: string; name: string; email: string } } | null;
    /** Simula falha ao conferir a sessão: `throw` (sem rede) ou um erro com status. */
    sessionFailure?: 'throw' | { status?: number };
    signIn?: Result;
    signUp?: Result;
    accounts?: { providerId: string }[];
    changePassword?: Result;
  } = {},
) {
  const calls: string[] = [];
  const client = {
    getSession: async () => {
      const failure = overrides.sessionFailure;
      if (failure === 'throw') throw new TypeError('Failed to fetch');
      if (failure) return { data: null, error: failure };
      return { data: overrides.session ?? null, error: null };
    },
    signIn: {
      email: async () => {
        calls.push('signIn');
        return (
          overrides.signIn ?? {
            data: null,
            error: { code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 },
          }
        );
      },
      social: async () => ({ data: null, error: null }),
    },
    signUp: {
      email: async () => {
        calls.push('signUp');
        return overrides.signUp ?? { data: null, error: null };
      },
    },
    listAccounts: async () => ({ data: overrides.accounts ?? [], error: null }),
    changePassword: async (input: unknown) => {
      calls.push(`changePassword:${JSON.stringify(input)}`);
      return overrides.changePassword ?? { data: null, error: null };
    },
    signOut: async () => {
      calls.push('signOut');
      return { data: null, error: null };
    },
  };
  return { client: client as unknown as TramakiAuthClient, calls };
}
