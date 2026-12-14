import { createSign } from 'node:crypto';

/** Token de injeção do GitHub App. O valor é `null` quando o app não está configurado. */
export const GITHUB_APP = Symbol('GITHUB_APP');

/**
 * GitHub App do workspace (ADR 0019): só leitura de issues, PRs e metadata. Interface pequena para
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
    if (!response.ok) throw new Error(`GitHub recusou o token da instalação (${response.status})`);
    const body = (await response.json()) as { token: string; expires_at: string };
    this.tokens.set(installationId, { token: body.token, expiresAt: Date.parse(body.expires_at) });
    return body.token;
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
