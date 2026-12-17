import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@tramaki/db';
import { loadEnv } from '../config.js';
import { createTestApp, hasDatabase, type TestApp, uniqueEmail } from '../testing/test-app.js';
import { createAuth } from './auth.js';

// Integração com Postgres real: roda quando DATABASE_URL existe (CI e `pnpm db:up` no local).
describe.skipIf(!hasDatabase)('auth (integração)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t?.close());

  it('health e auth-config são públicos e /api/me exige sessão', async () => {
    expect((await t.request('GET', '/api/health')).status).toBe(200);
    const config = await t.request('GET', '/api/auth-config');
    expect(await config.json()).toEqual({
      socialProviders: [],
      emailEnabled: false,
      ssoEnabled: true,
      semanticSearch: false,
      signup: 'open',
    });
    expect((await t.request('GET', '/api/me')).status).toBe(401);
  });

  it('cadastra, entra e lê o próprio usuário', async () => {
    const email = uniqueEmail();
    const password = 'senha-segura-123';
    await t.signUp('Ana', email);

    const wrong = await t.request('POST', '/api/auth/sign-in/email', {
      body: { email, password: 'errada-123456' },
    });
    expect(wrong.status).toBe(401);

    const signIn = await t.request('POST', '/api/auth/sign-in/email', {
      body: { email, password },
    });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const me = await t.request('GET', '/api/me', { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ name: 'Ana', email, emailVerified: false });
  });

  // O Better Auth desliga a checagem de origem com NODE_ENV=test (o Vitest define assim);
  // aqui fica só a config. A recusa (403) foi verificada com o server rodando.
  it('só confia na PUBLIC_URL', () => {
    const env = loadEnv({
      ...process.env,
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      COLLAB_SECRET: 'b'.repeat(32),
      PUBLIC_URL: 'https://wiki.example.com',
    });
    const auth = createAuth(env, createDb(env.DATABASE_URL), undefined);
    expect(auth.options.trustedOrigins).toEqual(['https://wiki.example.com']);
  });
});
