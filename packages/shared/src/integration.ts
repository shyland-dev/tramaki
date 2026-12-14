/**
 * Integrações do workspace (ADR 0019). Hoje só o GitHub (app por workspace); Jira e Bitbucket
 * entram depois no mesmo molde.
 */
export const INTEGRATION_PROVIDERS = ['github'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_LABELS: Record<IntegrationProvider, string> = { github: 'GitHub' };

export interface IntegrationStatus {
  provider: IntegrationProvider;
  /** O servidor tem o app configurado (no self-host, só com as variáveis do app). */
  available: boolean;
  connection: { account: string; connectedAt: string; connectedBy: string | null } | null;
}

/** Resultado da volta da instalação, na query da aba Integrações (`?github=...`). */
export const INTEGRATION_RESULTS = ['connected', 'denied', 'expired', 'failed'] as const;
export type IntegrationResult = (typeof INTEGRATION_RESULTS)[number];

/** Issue ou PR reconhecido numa URL (só os padrões dos provedores; nada de URL qualquer). */
export interface IntegrationRef {
  provider: IntegrationProvider;
  kind: 'issue' | 'pull';
  owner: string;
  repo: string;
  number: number;
  /** Forma curta: `dono/repo#12`. */
  ref: string;
  /** URL canônica, sem query nem âncora. */
  url: string;
}

const GITHUB_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(issues|pull)\/(\d+)\/?(?:[?#].*)?$/;

export function parseIntegrationUrl(value: string): IntegrationRef | null {
  const match = GITHUB_URL.exec(value.trim());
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

/** Cartão de um link vivo (GET .../integrations/preview). Sem acesso: `available` false. */
export type IntegrationPreview =
  | (IntegrationRef & {
      available: true;
      title: string;
      state: 'open' | 'closed' | 'merged' | 'draft';
      author: string | null;
    })
  | (IntegrationRef & { available: false });
