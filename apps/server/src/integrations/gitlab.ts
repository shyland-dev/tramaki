import type { GitHost } from '../git/git-host.js';
import { GitLabHost } from '../git/gitlab-host.js';
import {
  OAuthRevokedError,
  type OAuthConnection,
  type OAuthGit,
  type OAuthIntegration,
  type OAuthTokenSet,
} from './oauth.js';

/** GitLab por OAuth 2.0, para publicar no Git (ADR 0032). */
export type GitLab = OAuthIntegration & OAuthGit;

export interface GitLabConfig {
  clientId: string;
  clientSecret: string;
  /** gitlab.com ou o GitLab da empresa, sem barra no fim. */
  site: string;
  /** Redirect URI do app (`<PUBLIC_URL>/api/integrations/gitlab/callback`). */
  redirectUri: string;
}

export const GITLAB_COM = 'https://gitlab.com';
/** O GitLab não tem um escopo menor que escreva commits e abra merge requests pela API. */
const SCOPE = 'api';

export class GitLabClient implements GitLab {
  constructor(private readonly config: GitLabConfig) {}

  authorizeUrl(state: string): string {
    const url = new URL(`${this.config.site}/oauth/authorize`);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPE);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async connect(code: string): Promise<OAuthConnection | null> {
    const tokens = await this.token({ grant_type: 'authorization_code', code }).catch(() => null);
    if (!tokens) return null;
    const response = await fetch(`${this.config.site}/api/v4/user`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!response.ok) return null;
    const account = (await response.json()) as { id: number; username: string };
    return {
      externalId: String(account.id),
      account: account.username,
      refreshToken: tokens.refreshToken,
    };
  }

  refresh(refreshToken: string): Promise<OAuthTokenSet> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  git(token: () => Promise<string>): GitHost {
    return new GitLabHost(this.config.site, token);
  }

  private async token(grant: Record<string, string>): Promise<OAuthTokenSet> {
    const response = await fetch(`${this.config.site}/oauth/token`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        ...grant,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        redirect_uri: this.config.redirectUri,
      }),
    });
    // 400/401: grant inválido (revogado, vencido ou já usado).
    if (response.status >= 400 && response.status < 500) throw new OAuthRevokedError();
    if (!response.ok) throw new Error(`GitLab respondeu ${response.status}`);
    const body = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!body.refresh_token) throw new OAuthRevokedError();
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresIn: body.expires_in ?? 7200,
    };
  }
}

/** O GitLab só existe com as duas variáveis do app OAuth; sem elas a integração some da tela. */
export function createGitLab(env: {
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
  GITLAB_URL?: string;
  PUBLIC_URL: string;
}): GitLab | null {
  if (!env.GITLAB_CLIENT_ID || !env.GITLAB_CLIENT_SECRET) return null;
  return new GitLabClient({
    clientId: env.GITLAB_CLIENT_ID,
    clientSecret: env.GITLAB_CLIENT_SECRET,
    site: (env.GITLAB_URL ?? GITLAB_COM).replace(/\/+$/, ''),
    redirectUri: new URL('/api/integrations/gitlab/callback', env.PUBLIC_URL).toString(),
  });
}
