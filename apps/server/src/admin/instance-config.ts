import { createPrivateKey, hkdfSync } from 'node:crypto';
import { eq, schema, type Db } from '@tramaki/db';
import {
  CONFIG_FIELDS,
  CONFIG_GROUPS,
  type ConfigGroup,
  type ConfigGroupView,
  type ConfigValues,
} from '@tramaki/shared';
import type { DbOrTx } from '../audit/audit.js';
import type { Env } from '../config.js';
import { createBitbucket, type Bitbucket } from '../integrations/bitbucket.js';
import { createGitHubApp, type GitHubApp } from '../integrations/github-app.js';
import { createGitLab, type GitLab } from '../integrations/gitlab.js';
import { createJira, type Jira } from '../integrations/jira.js';
import { openToken, sealToken } from '../integrations/token-crypto.js';
import { writeSetting } from './instance-settings.js';

const { instanceSetting } = schema;

/** Clientes das integrações em uso. O objeto é um só: salvar no /admin troca o conteúdo dele. */
export interface IntegrationClients {
  github: GitHubApp | null;
  gitlab: GitLab | null;
  jira: Jira | null;
  bitbucket: Bitbucket | null;
}

const settingKey = (group: ConfigGroup) => `config.${group}`;

/** Caminho que o provedor chama na volta. */
const CALLBACKS: Record<ConfigGroup, string | null> = {
  github: '/api/integrations/github/setup',
  gitlab: '/api/integrations/gitlab/callback',
  jira: '/api/integrations/jira/callback',
  bitbucket: '/api/integrations/bitbucket/callback',
  smtp: null,
};

/**
 * Integrações e email da instalação (ADR 0030). O `.env` vale primeiro: um grupo completo nele não
 * muda pela tela. Os outros ficam no banco, cifrados (AES-256-GCM) com chave derivada do
 * `BETTER_AUTH_SECRET`, e nunca voltam pela API.
 *
 * As integrações valem na hora. O email é lido pelo Better Auth ao subir: mudança nele fica pendente
 * até reiniciar o server.
 */
export class InstanceConfig {
  readonly clients: IntegrationClients = {
    github: null,
    gitlab: null,
    jira: null,
    bitbucket: null,
  };
  private readonly key: Buffer;
  private stored = new Map<ConfigGroup, ConfigValues | null>();
  private smtpAtBoot: string | undefined;

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    /** Nos testes, clientes falsos no lugar dos de verdade. */
    private readonly overrides: Partial<IntegrationClients> = {},
  ) {
    this.key = Buffer.from(
      hkdfSync('sha256', env.BETTER_AUTH_SECRET, '', 'tramaki-instance-config', 32),
    );
  }

  /** Lê o banco e recria os clientes. Chamado ao subir e depois de cada mudança. */
  async load(): Promise<void> {
    const rows = await this.db.select().from(instanceSetting);
    const stored = new Map<ConfigGroup, ConfigValues | null>();
    for (const group of CONFIG_GROUPS) {
      const row = rows.find((item) => item.key === settingKey(group));
      if (row) stored.set(group, this.open(row.value));
    }
    this.stored = stored;
    const env = this.effective();
    this.clients.github = this.overrides.github ?? createGitHubApp(env);
    this.clients.gitlab = this.overrides.gitlab ?? createGitLab(env);
    this.clients.jira = this.overrides.jira ?? createJira(env);
    this.clients.bitbucket = this.overrides.bitbucket ?? createBitbucket(env);
    this.smtpAtBoot ??= this.fingerprint('smtp');
  }

  /** O ambiente com os grupos salvos no /admin no lugar dos que faltam no `.env`. */
  effective(): Env {
    const merged: Record<string, unknown> = { ...this.env };
    for (const group of CONFIG_GROUPS) {
      const values = this.stored.get(group);
      if (!values || this.inEnv(group)) continue;
      for (const field of CONFIG_FIELDS[group])
        merged[field.env] = values[field.name]?.trim() || undefined;
      if (group === 'smtp') {
        merged['SMTP_PORT'] = Number(values['port']);
        merged['SMTP_SECURE'] = values['secure'] === 'true';
      }
    }
    return merged as Env;
  }

  views(): ConfigGroupView[] {
    return CONFIG_GROUPS.map((group) => {
      const fixed = this.inEnv(group);
      const saved = this.stored.has(group);
      const values = fixed ? {} : (this.stored.get(group) ?? {});
      const path = CALLBACKS[group];
      return {
        group,
        source: fixed ? 'env' : saved ? 'admin' : null,
        values: Object.fromEntries(
          CONFIG_FIELDS[group]
            .filter((field) => !field.secret && values[field.name])
            .map((field) => [field.name, values[field.name]!]),
        ),
        secrets: CONFIG_FIELDS[group]
          .filter((field) => field.secret && values[field.name])
          .map((field) => field.name),
        unreadable: !fixed && saved && !this.stored.get(group),
        restartPending: group === 'smtp' && this.fingerprint('smtp') !== this.smtpAtBoot,
        callbackUrl: path && new URL(path, this.env.PUBLIC_URL).href,
      };
    });
  }

  /**
   * Junta o que foi digitado com os secretos já salvos (campo secreto vazio = manter). Trocar o
   * servidor (email ou GitLab) exige o segredo de novo: senão daria para mandar o salvo a outro.
   */
  complete(group: ConfigGroup, typed: ConfigValues): ConfigValues {
    const current = this.stored.get(group) ?? {};
    const server = group === 'smtp' ? 'host' : group === 'gitlab' ? 'url' : null;
    const moved = server && (typed[server]?.trim() || undefined) !== current[server];
    const saved = moved ? {} : current;
    const values: ConfigValues = {};
    for (const field of CONFIG_FIELDS[group]) {
      const value = typed[field.name]?.trim() || (field.secret ? saved[field.name] : undefined);
      if (value) values[field.name] = value;
    }
    return values;
  }

  inEnv(group: ConfigGroup): boolean {
    const env = this.env as unknown as Record<string, unknown>;
    // SMTP_PORT e SMTP_SECURE têm padrão: sozinhos não configuram nada.
    const required =
      group === 'smtp'
        ? ['SMTP_HOST', 'SMTP_FROM']
        : CONFIG_FIELDS[group].filter((field) => !field.optional).map((field) => field.env);
    return required.every((name) => Boolean(env[name]));
  }

  async save(db: DbOrTx, group: ConfigGroup, values: ConfigValues): Promise<void> {
    await writeSetting(db, settingKey(group), {
      sealed: sealToken(this.key, JSON.stringify(values)),
    });
  }

  async remove(db: DbOrTx, group: ConfigGroup): Promise<boolean> {
    const removed = await db
      .delete(instanceSetting)
      .where(eq(instanceSetting.key, settingKey(group)))
      .returning({ key: instanceSetting.key });
    return removed.length > 0;
  }

  /** null: cifrado com outro segredo (BETTER_AUTH_SECRET trocado) ou adulterado. */
  private open(value: unknown): ConfigValues | null {
    const sealed = (value as { sealed?: unknown } | null)?.sealed;
    const plain = typeof sealed === 'string' ? openToken(this.key, sealed) : null;
    return plain ? (JSON.parse(plain) as ConfigValues) : null;
  }

  private fingerprint(group: ConfigGroup): string {
    const env = this.effective() as unknown as Record<string, unknown>;
    return JSON.stringify(CONFIG_FIELDS[group].map((field) => env[field.env] ?? null));
  }
}

/** A chave do GitHub App é um PEM que dá para usar? (no `.env` ela vem com `\n` escritos) */
export function isPrivateKey(pem: string): boolean {
  try {
    createPrivateKey(pem.replace(/\\n/g, '\n'));
    return true;
  } catch {
    return false;
  }
}
