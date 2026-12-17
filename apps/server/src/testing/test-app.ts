import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createDb, runMigrations, sql, type Db } from '@tramaki/db';
import { AppModule } from '../app.module.js';
import { InstanceConfig } from '../admin/instance-config.js';
import { adminConfig } from '../admin/instance.js';
import { createAuth } from '../auth/auth.js';
import { authConfig } from '../auth/auth-config.js';
import { mountOAuthDiscovery } from '../auth/oauth-discovery.js';
import { loadEnv } from '../config.js';
import type { Embedder } from '../search/embedder.js';
import type { GitHubApp } from '../integrations/github-app.js';
import type { GitLab } from '../integrations/gitlab.js';
import type { Bitbucket } from '../integrations/bitbucket.js';
import type { Jira } from '../integrations/jira.js';

export const ORIGIN = 'http://localhost';
/** Segredo do collab nos testes (a rota interna de fechar sessão é testada com ele). */
export const TEST_COLLAB_SECRET = randomBytes(32).toString('hex');
/**
 * Segredo do Better Auth nos testes: fixo, porque ele cifra a chave do JWKS no banco, que é
 * compartilhada pelos arquivos de teste (rodam em paralelo, cada um com seu app).
 */
export const TEST_AUTH_SECRET = 'tramaki-test-secret-'.padEnd(64, '0');
export const hasDatabase = Boolean(process.env.DATABASE_URL);

export interface TestApp {
  app: INestApplication;
  db: Db;
  url: string;
  /** Requisição JSON com Origin confiável e, se passado, o cookie de sessão. */
  request(
    method: string,
    path: string,
    options?: { body?: unknown; cookie?: string; zip?: Buffer },
  ): Promise<Response>;
  /** Cria um usuário com email único e devolve o cookie da sessão. */
  signUp(name?: string, email?: string): Promise<{ cookie: string; email: string; userId: string }>;
  close(): Promise<void>;
}

export const uniqueEmail = (prefix = 'user') =>
  `${prefix}-${randomBytes(6).toString('hex')}@example.com`;

async function createIsolatedDatabase(url: string) {
  const name = `tramaki_test_${randomBytes(6).toString('hex')}`;
  const admin = createDb(url);
  await admin.execute(sql.raw(`create database ${name}`));
  const target = new URL(url);
  target.pathname = `/${name}`;
  return {
    url: target.href,
    async drop() {
      // Sem `force`: o pool resolve o `end()` antes de o Postgres fechar as conexões, e derrubá-las
      // aqui vira erro solto no teste. Espera elas saírem.
      for (let attempt = 1; ; attempt++) {
        try {
          await admin.execute(sql.raw(`drop database ${name}`));
          break;
        } catch (error) {
          if (attempt === 50) throw error;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      await admin.$client.end();
    },
  };
}

// Sobe o server inteiro numa porta livre, com o Postgres de DATABASE_URL.
// As migrations são aplicadas uma vez no globalSetup (src/testing/global-setup.ts).
export async function createTestApp(
  options: {
    mcpRateLimit?: number;
    /** Banco só deste teste, apagado no fim: para o que muda a instalação inteira (ADR 0030). */
    isolated?: boolean;
    /** Emails de admin da instalação (ADMIN_EMAILS). */
    adminEmails?: string[];
    githubApp?: GitHubApp;
    gitlab?: GitLab;
    jira?: Jira;
    bitbucket?: Bitbucket;
    /** Busca semântica (só nos testes dela; os outros não carregam o modelo). */
    embedder?: Embedder;
    /** Serviço de push falso (ADR 0037). */
    pushFetch?: typeof fetch;
    /** Libera avisos externos para servidores locais do teste (ADR 0042). */
    webhookPrivate?: boolean;
  } = {},
): Promise<TestApp> {
  const env = loadEnv({
    ...process.env,
    BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
    COLLAB_SECRET: TEST_COLLAB_SECRET,
    PUBLIC_URL: ORIGIN,
    ADMIN_EMAILS: options.adminEmails?.join(','),
  });
  const isolated = options.isolated ? await createIsolatedDatabase(env.DATABASE_URL) : null;
  const db = createDb(isolated?.url ?? env.DATABASE_URL);
  if (isolated) await runMigrations(db);
  const config = new InstanceConfig(db, env, {
    ...(options.githubApp && { github: options.githubApp }),
    ...(options.gitlab && { gitlab: options.gitlab }),
    ...(options.jira && { jira: options.jira }),
    ...(options.bitbucket && { bitbucket: options.bitbucket }),
  });
  await config.load();
  const auth = createAuth(env, db, undefined);
  const app = await NestFactory.create(
    AppModule.forRoot({
      auth,
      authConfig: authConfig(env, false, Boolean(options.embedder)),
      db,
      admins: adminConfig(env, false),
      collabSecret: env.COLLAB_SECRET,
      mcpRateLimit: options.mcpRateLimit ?? env.MCP_RATE_LIMIT,
      // Testes nunca saem para a internet.
      updates: { version: 'dev', check: false },
      push: {
        subject: 'https://tramaki.test',
        fetch: options.pushFetch ?? (() => Promise.resolve(new Response(null, { status: 201 }))),
      },
      webhooks: { publicUrl: ORIGIN, allowPrivate: options.webhookPrivate ?? false },
      config,
      integrationSecret: env.BETTER_AUTH_SECRET,
      embedder: options.embedder ?? null,
    }),
    {
      bodyParser: false,
      logger: false,
    },
  );
  // O MCP fica em /mcp, onde os clientes procuram (ADR 0013).
  app.setGlobalPrefix('api', { exclude: ['mcp'] });
  mountOAuthDiscovery(app, auth);
  await app.listen(0);
  const url = (await app.getUrl()).replace('[::1]', 'localhost');

  const request: TestApp['request'] = (method, path, { body, cookie, zip } = {}) =>
    fetch(`${url}${path}`, {
      method,
      headers: {
        Origin: ORIGIN,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(zip && { 'Content-Type': 'application/zip' }),
        ...(cookie && { cookie }),
      },
      body: zip ? new Uint8Array(zip) : body === undefined ? undefined : JSON.stringify(body),
    });

  return {
    app,
    db,
    url,
    request,
    async signUp(name = 'Pessoa', email = uniqueEmail()) {
      const response = await request('POST', '/api/auth/sign-up/email', {
        body: { name, email, password: 'senha-segura-123' },
      });
      if (!response.ok) throw new Error(`sign-up falhou: ${response.status}`);
      const cookie = response.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      const { user } = (await response.json()) as { user: { id: string } };
      return { cookie, email, userId: user.id };
    },
    close: async () => {
      await app.close();
      if (!isolated) return;
      await db.$client.end();
      await isolated.drop();
    },
  };
}
