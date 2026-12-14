// Mensagens em pt-BR para os códigos de erro do Better Auth. O resto cai na mensagem genérica.
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Email ou senha incorretos.',
  INVALID_EMAIL: 'Email inválido.',
  INVALID_PASSWORD: 'A senha atual não confere.',
  CREDENTIAL_ACCOUNT_NOT_FOUND: 'Esta conta entra por GitHub, Google ou Microsoft e não tem senha.',
  USER_ALREADY_EXISTS: 'Já existe uma conta com este email.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Já existe uma conta com este email.',
  EMAIL_NOT_VERIFIED:
    'Confirme seu email antes de entrar. Enviamos um link para a sua caixa de entrada.',
  PASSWORD_TOO_SHORT: 'A senha precisa de pelo menos 8 caracteres.',
  PASSWORD_TOO_LONG: 'A senha é longa demais.',
};

export const GENERIC_ERROR = 'Não foi possível concluir agora. Tente de novo em instantes.';

export function authErrorMessage(
  error: { code?: string; status?: number } | null | undefined,
): string {
  if (error?.status === 429) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
  return (error?.code && MESSAGES[error.code]) || GENERIC_ERROR;
}
