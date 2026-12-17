import { createSign } from 'node:crypto';
import type { GitHubRef, IntegrationDetails } from '@tramaki/shared';
import type { GitHost } from '../git/git-host.js';
import { GitHubHost } from '../git/github-host.js';
import { OAuthRevokedError } from './oauth.js';

/**
 * GitHub App do workspace: lê issues e PRs (ADR 0019) e, se o app tiver escrita, envia o Publicado
 * para os repositórios da instalação (ADR 0032). Interface pequena para
 * os testes trocarem por um falso (eles nunca saem para a internet).
 */
export interface GitHubApp {
  /** Página do GitHub onde a pessoa instala o app e escolhe os repositórios. */
  installUrl(state: string): string;
  /**
   * Confere que quem voltou da instalação tem acesso a ela: troca o `code` (autorização do
   * usuário durante a instalação) por um token e procura a instalação nas dele. Sem isso, um admin
   * poderia ligar o workspace à instalação de outra conta só sabendo o número. Devolve a conta
   * (login) da instalação ou null.
   */
  verifyInstallation(code: string, installationId: string): Promise<string | null>;
  /** Token de instalação para ler a API (1 h; guardado em memória até perto de vencer). */
  installationToken(installationId: string): Promise<string>;
  /** Título, estado e autor de uma issue ou PR. null se a instalação não enxerga o repositório. */
  details(installationId: string, ref: GitHubRef): Promise<IntegrationDetails | null>;
  /** Repositórios da instalação, para o envio do Publicado. */
  git(installationId: string): GitHost;
}

export interface GitHubAppConfig {
  appId: string;
  slug: string;
  privateKey: string;
  clientId: string;
  clientSecret: string;
}

const API = 'https://api.github.com';
const HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'Tramaki',
};

export class GitHubAppClient implements GitHubApp {
  private readonly tokens = new Map<string, { token: string; expiresAt: number }>();

  constructor(private readonly config: GitHubAppConfig) {}

  installUrl(state: string): string {
    const url = new URL(`https://github.com/apps/${this.config.slug}/installations/new`);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async verifyInstallation(code: string, installationId: string): Promise<string | null> {
    const exchange = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code,
      }),
    });
    const { access_token: userToken } = (await exchange.json()) as { access_token?: string };
    if (!userToken) return null;
    // O token do usuário só serve para esta conferência e não é guardado.
    for (let page = 1; page <= 10; page++) {
      const response = await fetch(`${API}/user/installations?per_page=100&page=${page}`, {
        headers: { ...HEADERS, Authorization: `Bearer ${userToken}` },
      });
      if (!response.ok) return null;
      const { installations } = (await response.json()) as {
        installations: { id: number; account: { login: string } | null }[];
      };
      const found = installations.find((item) => String(item.id) === installationId);
      if (found) return found.account?.login ?? installationId;
      if (installations.length < 100) return null;
    }
    return null;
  }

  async installationToken(installationId: string): Promise<string> {
    const cached = this.tokens.get(installationId);
    if (cached && cached.expiresAt - Date.now() > 5 * 60_000) return cached.token;
    const response = await fetch(`${API}/app/installations/${installationId}/access_tokens`, {
      method: 'POST',
      headers: { ...HEADERS, Authorization: `Bearer ${this.appJwt()}` },
    });
    // 4xx: o app foi desinstalado no GitHub, ou a chave dele mudou.
    if (response.status >= 400 && response.status < 500) throw new OAuthRevokedError();
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
    const body = (await response.json()) as { token: string; expires_at: string };
    this.tokens.set(installationId, { token: body.token, expiresAt: Date.parse(body.expires_at) });
    return body.token;
  }

  async details(installationId: string, ref: GitHubRef): Promise<IntegrationDetails | null> {
    const token = await this.installationToken(installationId);
    const path = ref.kind === 'pull' ? 'pulls' : 'issues';
    const response = await fetch(
      `${API}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/${path}/${ref.number}`,
      { headers: { ...HEADERS, Authorization: `Bearer ${token}` } },
    );
    // 404: repositório fora da instalação (ou a issue não existe). 410: issue apagada.
    if (response.status === 404 || response.status === 410) return null;
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
    const body = (await response.json()) as {
      title: string;
      state: 'open' | 'closed';
      draft?: boolean;
      merged?: boolean;
      user: { login: string } | null;
    };
    const state = body.merged
      ? 'merged'
      : body.draft && body.state === 'open'
        ? 'draft'
        : body.state;
    return { title: body.title, state, person: body.user?.login ?? null };
  }

  git(installationId: string): GitHost {
    return new GitHubHost(() => this.installationToken(installationId));
  }

  /** JWT do app (RS256, 9 min), assinado com a chave privada. */
  private appJwt(): string {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iat: now - 60,
      exp: now + 540,
      iss: this.config.appId,
    })}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(this.config.privateKey);
    return `${unsigned}.${signature.toString('base64url')}`;
  }
}

/** O app só existe com as cinco variáveis; sem elas a integração some da tela. */
export function createGitHubApp(env: {
  GITHUB_APP_ID?: string;
  GITHUB_APP_SLUG?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  GITHUB_APP_CLIENT_ID?: string;
  GITHUB_APP_CLIENT_SECRET?: string;
}): GitHubApp | null {
  const {
    GITHUB_APP_ID: appId,
    GITHUB_APP_SLUG: slug,
    GITHUB_APP_PRIVATE_KEY: privateKey,
    GITHUB_APP_CLIENT_ID: clientId,
    GITHUB_APP_CLIENT_SECRET: clientSecret,
  } = env;
  if (!appId || !slug || !privateKey || !clientId || !clientSecret) return null;
  // No .env a chave PEM costuma vir numa linha só, com \n escritos.
  return new GitHubAppClient({
    appId,
    slug,
    privateKey: privateKey.replace(/\\n/g, '\n'),
    clientId,
    clientSecret,
  });
}
