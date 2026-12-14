import { currentMessages } from '../i18n/i18n';

// Mensagens para os códigos de erro do Better Auth, no idioma atual (ADR 0020). O resto cai na
// mensagem genérica.
export function genericError(): string {
  return currentMessages().common.genericError;
}

export function authErrorMessage(
  error: { code?: string; status?: number } | null | undefined,
): string {
  const t = currentMessages();
  if (error?.status === 429) return t.common.tooManyAttempts;
  return (error?.code && t.authErrors[error.code]) || t.common.genericError;
}
