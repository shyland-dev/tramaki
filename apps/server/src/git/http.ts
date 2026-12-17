import { OAuthRevokedError } from '../integrations/oauth.js';
import { GitError } from './git-host.js';

const TIMEOUT_MS = 30_000;

/**
 * Pedido à API de um provedor Git. Sem rede, limite de uso ou erro dele: `unreachable` (tentamos de
 * novo). As outras respostas voltam para quem chamou decidir.
 */
export async function gitFetch(url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GitError('unreachable');
  }
  const limited =
    response.status === 429 ||
    (response.status === 403 &&
      (response.headers.get('x-ratelimit-remaining') === '0' ||
        response.headers.has('retry-after')));
  if (limited || response.status >= 500) throw new GitError('unreachable', `${response.status}`);
  return response;
}

/** Token da conexão. Recusado pelo provedor: só reconectando. Outra falha: tentamos de novo. */
export async function gitToken(get: () => Promise<string>): Promise<string> {
  try {
    return await get();
  } catch (error) {
    throw new GitError(error instanceof OAuthRevokedError ? 'not_connected' : 'unreachable');
  }
}

/** Resposta inesperada: acesso revogado (401), sem permissão (403) ou o que o provedor disse, curto e sem segredos. */
export async function refused(response: Response): Promise<GitError> {
  if (response.status === 401) return new GitError('not_connected');
  const body = (await response.text().catch(() => '')).slice(0, 2000);
  let message = '';
  try {
    const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
    const found = parsed.message ?? parsed.error;
    message =
      typeof found === 'string'
        ? found
        : String((found as { message?: unknown } | undefined)?.message ?? '');
  } catch {
    // Corpo que não é JSON (ex.: página de erro): só o status.
  }
  const detail = `${response.status}${message ? `: ${message.slice(0, 200)}` : ''}`;
  return new GitError('no_permission', detail);
}
