import { z } from 'zod';

// Integrações e email configurados no /admin (ADR 0030). Os valores secretos só entram: a API nunca
// os devolve, só diz quais estão preenchidos.

export const CONFIG_GROUPS = ['github', 'gitlab', 'jira', 'bitbucket', 'smtp'] as const;
export type ConfigGroup = (typeof CONFIG_GROUPS)[number];

export interface ConfigField {
  name: string;
  /** Variável equivalente no `.env`. */
  env: string;
  secret?: boolean;
  optional?: boolean;
  /** Valor com várias linhas (chave PEM). */
  multiline?: boolean;
}

export const CONFIG_FIELDS: Record<ConfigGroup, readonly ConfigField[]> = {
  github: [
    { name: 'appId', env: 'GITHUB_APP_ID' },
    { name: 'slug', env: 'GITHUB_APP_SLUG' },
    { name: 'clientId', env: 'GITHUB_APP_CLIENT_ID' },
    { name: 'clientSecret', env: 'GITHUB_APP_CLIENT_SECRET', secret: true },
    { name: 'privateKey', env: 'GITHUB_APP_PRIVATE_KEY', secret: true, multiline: true },
  ],
  gitlab: [
    { name: 'url', env: 'GITLAB_URL', optional: true },
    { name: 'clientId', env: 'GITLAB_CLIENT_ID' },
    { name: 'clientSecret', env: 'GITLAB_CLIENT_SECRET', secret: true },
  ],
  jira: [
    { name: 'clientId', env: 'JIRA_CLIENT_ID' },
    { name: 'clientSecret', env: 'JIRA_CLIENT_SECRET', secret: true },
  ],
  bitbucket: [
    { name: 'clientId', env: 'BITBUCKET_CLIENT_ID' },
    { name: 'clientSecret', env: 'BITBUCKET_CLIENT_SECRET', secret: true },
  ],
  smtp: [
    { name: 'host', env: 'SMTP_HOST' },
    { name: 'port', env: 'SMTP_PORT' },
    { name: 'secure', env: 'SMTP_SECURE' },
    { name: 'user', env: 'SMTP_USER', optional: true },
    { name: 'password', env: 'SMTP_PASSWORD', secret: true, optional: true },
    { name: 'from', env: 'SMTP_FROM' },
  ],
};

export type ConfigValues = Record<string, string>;

/** Valores digitados. Secreto vazio mantém o que já está salvo. */
export const configUpdateSchema = z.object({
  values: z.record(z.string().max(40), z.string().max(10_000)),
});
export type ConfigUpdate = z.infer<typeof configUpdateSchema>;

/** O que falta ou está errado num grupo já completo (com os secretos salvos). Lista vazia: vale. */
export function configProblems(group: ConfigGroup, values: ConfigValues): string[] {
  const problems = CONFIG_FIELDS[group]
    .filter((field) => !field.optional && !values[field.name]?.trim())
    .map((field) => field.name);
  if (group === 'smtp') {
    const port = Number(values['port']);
    if (values['port'] && !(Number.isInteger(port) && port > 0 && port < 65536))
      problems.push('port');
    if (values['secure'] && !['true', 'false'].includes(values['secure'])) problems.push('secure');
  }
  if (group === 'gitlab' && values['url'] && !/^https?:\/\/[^\s/?#]+[^\s?#]*$/.test(values['url']))
    problems.push('url');
  return problems;
}

export interface ConfigGroupView {
  group: ConfigGroup;
  /** `env`: definido no servidor e só muda lá; `admin`: salvo no /admin; null: desligado. */
  source: 'env' | 'admin' | null;
  /** Valores não secretos salvos no /admin. */
  values: ConfigValues;
  /** Campos secretos preenchidos (só os nomes). */
  secrets: string[];
  /** Salvo com outro BETTER_AUTH_SECRET: precisa preencher de novo. */
  unreadable: boolean;
  /** Mudou depois que o server subiu e só vale quando ele reiniciar (email). */
  restartPending: boolean;
  /** URL para cadastrar no provedor. */
  callbackUrl: string | null;
}
