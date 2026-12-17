import type { GitHost } from '../git/git-host.js';

/**
 * Provedor ligado por OAuth com refresh token (Jira, GitLab e Bitbucket). Interface
 * pequena para os testes trocarem por um falso (eles nunca saem para a internet).
 */
export interface OAuthIntegration {
  /** Página do provedor onde a pessoa autoriza o acesso (e escolhe o site, no Jira). */
  authorizeUrl(state: string): string;
  /** Troca o `code` da volta pela conexão. null se o provedor recusou ou não há site. */
  connect(code: string): Promise<OAuthConnection | null>;
  /** Novo access token. O refresh token pode girar: o novo substitui o guardado. */
  refresh(refreshToken: string): Promise<OAuthTokenSet>;
}

/** Provedor OAuth que também recebe o Publicado (ADR 0032). */
export interface OAuthGit {
  git(token: () => Promise<string>): GitHost;
}

export interface OAuthConnection {
  externalId: string;
  account: string;
  refreshToken: string;
}

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string;
  /** Segundos até o access token vencer. */
  expiresIn: number;
}

/** O provedor recusou o refresh token (revogado ou vencido): a conexão precisa ser refeita. */
export class OAuthRevokedError extends Error {}
