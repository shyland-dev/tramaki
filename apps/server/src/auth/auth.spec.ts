import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createDb, runMigrations } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { loadEnv } from '../config.js';
import { createAuth } from './auth.js';
import { authConfig } from './auth-config.js';

// Integração com Postgres real: roda quando DATABASE_URL existe (CI e `pnpm db:up` no local).
describe.skipIf(!process.env.DATABASE_URL)('auth (integração)', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const env = loadEnv({
      ...process.env,
      BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      PUBLIC_URL: 'http://localhost',
    });
    const db = createDb(env.DATABASE_URL);
    await runMigrations(db);
    app = await NestFactory.create(
      AppModule.forRoot(createAuth(env, db, undefined), authConfig(env, false)),
      {
        bodyParser: false,
        logger: false,
      },
    );
    app.setGlobalPrefix('api');
    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', 'localhost');
  });

  afterAll(async () => {
    await app?.close();
  });

  const post = (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: JSON.stringify(body),
    });

  it('health e auth-config são públicos e /api/me exige sessão', async () => {
    expect((await fetch(`${baseUrl}/api/health`)).status).toBe(200);
    const config = await fetch(`${baseUrl}/api/auth-config`);
    expect(await config.json()).toEqual({ socialProviders: [], emailEnabled: false });
    expect((await fetch(`${baseUrl}/api/me`)).status).toBe(401);
  });

  it('cadastra, entra e lê o próprio usuário', async () => {
    const email = `user-${randomBytes(6).toString('hex')}@example.com`;
    const password = 'senha-segura-123';

    const signUp = await post('/api/auth/sign-up/email', { name: 'Ana', email, password });
    expect(signUp.status).toBe(200);

    expect(
      (await post('/api/auth/sign-in/email', { email, password: 'errada-123456' })).status,
    ).toBe(401);

    const signIn = await post('/api/auth/sign-in/email', { email, password });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const me = await fetch(`${baseUrl}/api/me`, { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ name: 'Ana', email, emailVerified: false });
  });

  // O Better Auth desliga a checagem de origem com NODE_ENV=test (o Vitest define assim);
  // aqui fica só a config. A recusa (403) foi verificada com o server rodando.
  it('só confia na PUBLIC_URL', () => {
    const env = loadEnv({
      ...process.env,
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      PUBLIC_URL: 'https://wiki.example.com',
    });
    const auth = createAuth(env, createDb(env.DATABASE_URL), undefined);
    expect(auth.options.trustedOrigins).toEqual(['https://wiki.example.com']);
  });
});
