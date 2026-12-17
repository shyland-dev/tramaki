import { BitbucketHost } from '../git/bitbucket-host.js';
import type { GitHost } from '../git/git-host.js';
import type { BitbucketRef, IntegrationDetails } from '@tramaki/shared';
import {
  OAuthRevokedError,
  type OAuthConnection,
  type OAuthGit,
  type OAuthIntegration,
  type OAuthTokenSet,
} from './oauth.js';

/** Bitbucket Cloud por OAuth 2.0: cartões de pull requests (ADR 0019) e publicar no Git (ADR 0032). */
export interface Bitbucket extends OAuthIntegration, OAuthGit {
  /** Título, estado e autor de um PR. null se a conta não enxerga o repositório. */
  details(accessToken: string, ref: BitbucketRef): Promise<IntegrationDetails | null>;
}

export interface BitbucketConfig {
  clientId: string;
  clientSecret: string;
}

const SITE = 'https://bitbucket.org';
const API = 'https://api.bitbucket.org/2.0';

export class BitbucketClient implements Bitbucket {
  constructor(private readonly config: BitbucketConfig) {}

  /** A URL de volta é a "Callback URL" cadastrada no consumer. */
  authorizeUrl(state: string): string {
    const url = new URL(`${SITE}/site/oauth2/authorize`);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    return url.toString();
  }

  async connect(code: string): Promise<OAuthConnection | null> {
    const tokens = await this.token({ grant_type: 'authorization_code', code }).catch(() => null);
    if (!tokens) return null;
    const response = await fetch(`${API}/user`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!response.ok) return null;
    const account = (await response.json()) as {
      uuid: string;
      username?: string;
      nickname?: string;
    };
    return {
      externalId: account.uuid,
      account: account.username ?? account.nickname ?? account.uuid,
      refreshToken: tokens.refreshToken,
    };
  }

  refresh(refreshToken: string): Promise<OAuthTokenSet> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  git(token: () => Promise<string>): GitHost {
    return new BitbucketHost(token);
  }

  async details(accessToken: string, ref: BitbucketRef): Promise<IntegrationDetails | null> {
    const response = await fetch(
      `${API}/repositories/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pullrequests/${ref.number}`,
      { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } },
    );
    // 404: o PR não existe ou a conta não enxerga o repositório; 403: sem permissão.
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) throw new Error(`Bitbucket respondeu ${response.status}`);
    const body = (await response.json()) as {
      title: string;
      state: 'OPEN' | 'MERGED' | 'DECLINED' | 'SUPERSEDED';
      draft?: boolean;
      author: { display_name: string } | null;
    };
    const state =
      body.state === 'MERGED'
        ? 'merged'
        : body.state === 'OPEN'
          ? body.draft
            ? 'draft'
            : 'open'
          : 'closed';
    return {
      title: body.title,
      state,
      ...(body.state === 'DECLINED' ? { stateLabel: 'Recusado' } : {}),
      person: body.author?.display_name ?? null,
    };
  }

  private async token(grant: Record<string, string>): Promise<OAuthTokenSet> {
    const response = await fetch(`${SITE}/site/oauth2/access_token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams(grant),
    });
    // 400/401: grant inválido (revogado, vencido ou já usado).
    if (response.status >= 400 && response.status < 500) throw new OAuthRevokedError();
    if (!response.ok) throw new Error(`Bitbucket respondeu ${response.status}`);
    const body = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    if (!body.refresh_token) throw new OAuthRevokedError();
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresIn: body.expires_in,
    };
  }
}

/** O Bitbucket só existe com as duas variáveis do consumer; sem elas a integração some da tela. */
export function createBitbucket(env: {
  BITBUCKET_CLIENT_ID?: string;
  BITBUCKET_CLIENT_SECRET?: string;
}): Bitbucket | null {
  if (!env.BITBUCKET_CLIENT_ID || !env.BITBUCKET_CLIENT_SECRET) return null;
  return new BitbucketClient({
    clientId: env.BITBUCKET_CLIENT_ID,
    clientSecret: env.BITBUCKET_CLIENT_SECRET,
  });
}
