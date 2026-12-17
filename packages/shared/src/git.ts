import { z } from 'zod';

/**
 * Envio do Publicado para um repositório Git (ADR 0032). Um destino vale para o workspace inteiro ou
 * para um space; o do space vale mais.
 */
export const GIT_PROVIDERS = ['github', 'gitlab', 'bitbucket'] as const;
export type GitProvider = (typeof GIT_PROVIDERS)[number];

/** `directories`: cada página é um diretório com README.md. `files`: cada página é um arquivo .md. */
export const GIT_LAYOUTS = ['directories', 'files'] as const;
export type GitLayout = (typeof GIT_LAYOUTS)[number];

/** Commit direto na branch ou pull request (merge request no GitLab). */
export const GIT_MODES = ['commit', 'pull'] as const;
export type GitMode = (typeof GIT_MODES)[number];

/** Destino do workspace inteiro no lugar do id do space, nas rotas. */
export const GIT_WORKSPACE_SCOPE = 'workspace';

const SEGMENT = /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u;

export const gitTargetSchema = z.object({
  provider: z.enum(GIT_PROVIDERS),
  /** `dono/repositorio`; no GitLab pode ter subgrupos. */
  repository: z
    .string()
    .trim()
    .max(300)
    .regex(/^[\w.-]+(?:\/[\w.-]+)+$/, 'Escolha um repositório.')
    .refine(
      (value) => !value.split('/').some((part) => /^\.+$/.test(part)),
      'Escolha um repositório.',
    ),
  branch: z
    .string()
    .trim()
    .min(1, 'Informe a branch.')
    .max(200)
    // Subconjunto seguro das regras do git para nomes de branch.
    .regex(/^(?!.*(?:\.\.|\/\/|\.lock$|[/.]$))[\w][\w./-]*$/, 'Nome de branch inválido.'),
  /** Pasta no repositório onde tudo fica; vazio = raiz. */
  directory: z
    .string()
    .trim()
    .max(200)
    .transform((value) => value.replace(/^\/+|\/+$/g, ''))
    .refine(
      (value) =>
        !value || value.split('/').every((part) => SEGMENT.test(part) && !part.endsWith('.')),
      'Pasta inválida: use só letras, números, hífens e barras.',
    ),
  layout: z.enum(GIT_LAYOUTS),
  mode: z.enum(GIT_MODES),
  /** Só no destino do workspace: leva também os spaces restritos. */
  includeRestricted: z.boolean().default(false),
});
export type GitTargetSettings = z.infer<typeof gitTargetSchema>;

export const GIT_ERROR_CODES = [
  'not_connected',
  'no_permission',
  'repository_missing',
  'branch_missing',
  'empty_repository',
  /** Já existe no repositório um arquivo com o mesmo caminho que não é do Tramaki. */
  'conflict',
  'too_large',
  'unreachable',
] as const;
export type GitErrorCode = (typeof GIT_ERROR_CODES)[number];

export type GitTargetStatus = 'pending' | 'ok' | 'error';

/** Destino como a aba Integrações mostra. */
export interface GitTargetView extends GitTargetSettings {
  /** null = workspace inteiro. */
  spaceId: string | null;
  spaceName: string | null;
  status: GitTargetStatus;
  error: GitErrorCode | null;
  /** Complemento do erro: os arquivos em conflito ou o que o provedor respondeu. */
  errorDetail: string | null;
  /** O server tenta de novo sozinho. */
  retrying: boolean;
  lastSyncedAt: string | null;
  /** Último commit ou PR. */
  lastUrl: string | null;
  /** Páginas no repositório. */
  files: number;
}

/** GET /api/workspaces/:workspaceId/git */
export interface GitPublishing {
  /** Provedores conectados neste workspace. */
  providers: { provider: GitProvider; account: string }[];
  targets: GitTargetView[];
}

export interface GitRepositoryOption {
  name: string;
  defaultBranch: string;
}
