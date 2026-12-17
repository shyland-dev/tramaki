/**
 * Integrações do workspace (ADR 0019): GitHub (app por workspace), GitLab, Jira e
 * Bitbucket (OAuth), todos por workspace. O GitLab só recebe o Publicado (ADR 0032), sem cartões.
 */
export const INTEGRATION_PROVIDERS = ['github', 'gitlab', 'jira', 'bitbucket'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_LABELS: Record<IntegrationProvider, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  jira: 'Jira',
  bitbucket: 'Bitbucket',
};

export interface IntegrationStatus {
  provider: IntegrationProvider;
  /** O servidor tem o app configurado (no self-host, só com as variáveis do app). */
  available: boolean;
  connection: { account: string; connectedAt: string; connectedBy: string | null } | null;
}

/** Resultado da volta da conexão, na query da aba Integrações (`?github=...`, `?jira=...`). */
export const INTEGRATION_RESULTS = ['connected', 'denied', 'expired', 'failed'] as const;
export type IntegrationResult = (typeof INTEGRATION_RESULTS)[number];

/** Issue ou PR do GitHub reconhecido numa URL. */
export interface GitHubRef {
  provider: 'github';
  kind: 'issue' | 'pull';
  owner: string;
  repo: string;
  number: number;
  /** Forma curta: `dono/repo#12`. */
  ref: string;
  /** URL canônica, sem query nem âncora. */
  url: string;
}

/** Issue do Jira Cloud reconhecida numa URL (`<site>.atlassian.net/browse/CHAVE-12`). */
export interface JiraRef {
  provider: 'jira';
  kind: 'issue';
  /** Host do site, ex.: `acme.atlassian.net`. */
  site: string;
  key: string;
  /** Forma curta: a chave, `CHAVE-12`. */
  ref: string;
  url: string;
}

/** Pull request do Bitbucket Cloud reconhecido numa URL. */
export interface BitbucketRef {
  provider: 'bitbucket';
  kind: 'pull';
  /** Workspace do Bitbucket (dono do repositório). */
  owner: string;
  repo: string;
  number: number;
  /** Forma curta: `dono/repo#12`. */
  ref: string;
  url: string;
}

/** Link reconhecido numa URL (só os padrões dos provedores; nada de URL qualquer). */
export type IntegrationRef = GitHubRef | JiraRef | BitbucketRef;

const GITHUB_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(issues|pull)\/(\d+)\/?(?:[?#].*)?$/;
const BITBUCKET_URL =
  /^https:\/\/bitbucket\.org\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull-requests\/(\d+)(?:\/(?:diff|overview|commits|activity))?\/?(?:[?#].*)?$/;
const JIRA_URL =
  /^https:\/\/([a-z0-9][a-z0-9-]*)\.atlassian\.net\/browse\/([A-Z][A-Z0-9_]*-\d+)\/?(?:[?#].*)?$/;

export function parseIntegrationUrl(value: string): IntegrationRef | null {
  const text = value.trim();
  const jira = JIRA_URL.exec(text);
  if (jira) {
    const [, name, key] = jira as unknown as [string, string, string];
    const site = `${name}.atlassian.net`;
    return {
      provider: 'jira',
      kind: 'issue',
      site,
      key,
      ref: key,
      url: `https://${site}/browse/${key}`,
    };
  }
  const bitbucket = BITBUCKET_URL.exec(text);
  if (bitbucket) {
    const [, owner, repo, digits] = bitbucket as unknown as [string, string, string, string];
    const number = Number(digits);
    return {
      provider: 'bitbucket',
      kind: 'pull',
      owner,
      repo,
      number,
      ref: `${owner}/${repo}#${number}`,
      url: `https://bitbucket.org/${owner}/${repo}/pull-requests/${number}`,
    };
  }
  const match = GITHUB_URL.exec(text);
  if (!match) return null;
  const [, owner, repo, path, digits] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
  ];
  const kind = path === 'pull' ? 'pull' : 'issue';
  const number = Number(digits);
  return {
    provider: 'github',
    kind,
    owner,
    repo,
    number,
    ref: `${owner}/${repo}#${number}`,
    url: `https://github.com/${owner}/${repo}/${path}/${number}`,
  };
}

/**
 * Estado do cartão. GitHub e Bitbucket: aberta, fechada (recusado), mesclado, rascunho. Jira: a categoria do status
 * (a fazer = `open`, em andamento = `progress`, concluído = `closed`), com o nome em `stateLabel`.
 */
export type IntegrationState = 'open' | 'progress' | 'closed' | 'merged' | 'draft';

/** Detalhes que a API do provedor devolve para o cartão. */
export interface IntegrationDetails {
  title: string;
  state: IntegrationState;
  /** Nome do status como está no provedor (Jira), quando difere do estado genérico. */
  stateLabel?: string;
  /** Autor (GitHub, Bitbucket) ou responsável (Jira). */
  person: string | null;
}

/** Cartão de um link vivo (GET .../integrations/preview). Sem acesso: `available` false. */
export type IntegrationPreview =
  | (IntegrationRef & { available: true } & IntegrationDetails)
  | (IntegrationRef & { available: false });
