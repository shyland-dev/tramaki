import type { IntegrationDetails, IntegrationState, JiraRef } from '@tramaki/shared';
import {
  OAuthRevokedError,
  type OAuthConnection,
  type OAuthIntegration,
  type OAuthTokenSet,
} from './oauth.js';

/** Token de injeção do Jira. O valor é `null` quando o app OAuth não está configurado. */
export const JIRA = Symbol('JIRA');

/** Jira Cloud por OAuth 2.0 (3LO), só leitura de issues (ADR 0019). */
export interface Jira extends OAuthIntegration {
  /** Título, status e responsável de uma issue. null se a conta não enxerga a issue. */
  details(accessToken: string, cloudId: string, ref: JiraRef): Promise<IntegrationDetails | null>;
}

export interface JiraConfig {
  clientId: string;
  clientSecret: string;
  /** URL de volta registrada no app da Atlassian (`<PUBLIC_URL>/api/integrations/jira/callback`). */
  redirectUri: string;
}

const AUTH = 'https://auth.atlassian.com';
const API = 'https://api.atlassian.com';
/** Leitura de issues e `offline_access` para ganhar o refresh token. */
const SCOPES = 'read:jira-work offline_access';

/** Categoria do status no Jira (`new`, `indeterminate`, `done`) para o estado do cartão. */
const STATES: Record<string, IntegrationState> = {
  new: 'open',
  indeterminate: 'progress',
  done: 'closed',
};

export class JiraClient implements Jira {
  constructor(private readonly config: JiraConfig) {}

  authorizeUrl(state: string): string {
    const url = new URL(`${AUTH}/authorize`);
    url.searchParams.set('audience', 'api.atlassian.com');
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('scope', SCOPES);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('state', state);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('prompt', 'consent');
    return url.toString();
  }

  async connect(code: string): Promise<OAuthConnection | null> {
    const tokens = await this.token({ grant_type: 'authorization_code', code }).catch(() => null);
    if (!tokens) return null;
    // Sites que a pessoa liberou na tela de consentimento; o primeiro com Jira vira a conexão.
    const response = await fetch(`${API}/oauth/token/accessible-resources`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!response.ok) return null;
    const sites = (await response.json()) as { id: string; url: string; scopes: string[] }[];
    const site = sites.find((item) => item.scopes.includes('read:jira-work'));
    if (!site) return null;
    return {
      externalId: site.id,
      account: new URL(site.url).host,
      refreshToken: tokens.refreshToken,
    };
  }

  refresh(refreshToken: string): Promise<OAuthTokenSet> {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async details(
    accessToken: string,
    cloudId: string,
    ref: JiraRef,
  ): Promise<IntegrationDetails | null> {
    const response = await fetch(
      `${API}/ex/jira/${encodeURIComponent(cloudId)}/rest/api/3/issue/${encodeURIComponent(ref.key)}?fields=summary,status,assignee`,
      { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } },
    );
    // 404: a issue não existe ou a conta não tem acesso ao projeto.
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) throw new Error(`Jira respondeu ${response.status}`);
    const { fields } = (await response.json()) as {
      fields: {
        summary: string;
        status: { name: string; statusCategory?: { key: string } } | null;
        assignee: { displayName: string } | null;
      };
    };
    return {
      title: fields.summary,
      state: STATES[fields.status?.statusCategory?.key ?? ''] ?? 'open',
      stateLabel: fields.status?.name,
      person: fields.assignee?.displayName ?? null,
    };
  }

  private async token(grant: Record<string, string>): Promise<OAuthTokenSet> {
    const response = await fetch(`${AUTH}/oauth/token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...grant,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        redirect_uri: this.config.redirectUri,
      }),
    });
    // 400/401/403: grant inválido (revogado, vencido ou já usado).
    if (response.status >= 400 && response.status < 500) throw new OAuthRevokedError();
    if (!response.ok) throw new Error(`Atlassian respondeu ${response.status}`);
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

/** O Jira só existe com as duas variáveis do app OAuth; sem elas a integração some da tela. */
export function createJira(env: {
  JIRA_CLIENT_ID?: string;
  JIRA_CLIENT_SECRET?: string;
  PUBLIC_URL: string;
}): Jira | null {
  if (!env.JIRA_CLIENT_ID || !env.JIRA_CLIENT_SECRET) return null;
  return new JiraClient({
    clientId: env.JIRA_CLIENT_ID,
    clientSecret: env.JIRA_CLIENT_SECRET,
    redirectUri: new URL('/api/integrations/jira/callback', env.PUBLIC_URL).toString(),
  });
}
