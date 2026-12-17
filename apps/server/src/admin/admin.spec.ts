import { eq, schema, sql } from '@tramaki/db';
import type { AdminList, AdminUser, AdminWorkspace, Me } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAgent } from '../testing/agent.js';
import { createTestApp, hasDatabase, type TestApp, uniqueEmail } from '../testing/test-app.js';
import { adminConfig, adminSource } from './instance.js';

describe('adminSource', () => {
  const account = { email: 'Dona@Example.com', emailVerified: false };
  const env = { ADMIN_EMAILS: ['dona@example.COM'] };

  it('com SMTP, o email do ADMIN_EMAILS só vale confirmado', () => {
    expect(adminSource(adminConfig(env, true), account, false)).toBeNull();
    expect(adminSource(adminConfig(env, true), { ...account, emailVerified: true }, false)).toBe(
      'env',
    );
    expect(adminSource(adminConfig(env, false), account, false)).toBe('env');
  });

  it('fora da lista, vale o que outro admin deu', () => {
    const other = { email: 'x@example.com', emailVerified: true };
    expect(adminSource(adminConfig(env, false), other, true)).toBe('granted');
    expect(adminSource(adminConfig(env, false), other, false)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('administração da instalação (integração)', () => {
  let t: TestApp;
  type Account = Awaited<ReturnType<TestApp['signUp']>>;
  let root: Account;

  const signIn = (email: string) =>
    t.request('POST', '/api/auth/sign-in/email', { body: { email, password: 'senha-segura-123' } });
  const patch = (as: Account, userId: string, body: unknown) =>
    t.request('PATCH', `/api/admin/users/${userId}`, { cookie: as.cookie, body });
  const find = async (email: string) => {
    const response = await t.request('GET', `/api/admin/users?q=${encodeURIComponent(email)}`, {
      cookie: root.cookie,
    });
    return ((await response.json()) as AdminList<AdminUser>).items[0];
  };
  const me = async (as: Account) =>
    (await (await t.request('GET', '/api/me', { cookie: as.cookie })).json()) as Me;

  beforeAll(async () => {
    const email = uniqueEmail('root');
    t = await createTestApp({ adminEmails: [email.toUpperCase()] });
    root = await t.signUp('Dona Raiz', email);
  });
  afterAll(() => t?.close());

  it('só admin da instalação entra, e o /api/me diz quem é', async () => {
    const common = await t.signUp('Comum');
    expect((await me(root)).admin).toBe(true);
    expect((await me(common)).admin).toBe(false);
    for (const path of ['users', 'workspaces']) {
      expect((await t.request('GET', `/api/admin/${path}`)).status).toBe(401);
      expect((await t.request('GET', `/api/admin/${path}`, { cookie: common.cookie })).status).toBe(
        403,
      );
    }
    expect((await patch(common, root.userId, { blocked: true })).status).toBe(403);
    expect((await patch(common, common.userId, { admin: true })).status).toBe(403);
  });

  it('não dá para virar admin pelas rotas de conta', async () => {
    const common = await t.signUp('Esperta');
    await t.request('POST', '/api/auth/update-user', {
      cookie: common.cookie,
      body: { name: 'Esperta', admin: true, role: 'admin' },
    });
    expect((await me(common)).admin).toBe(false);
  });

  it('bloquear encerra as sessões, recusa o login e o agente; desbloquear devolve', async () => {
    const person = await t.signUp('Bloqueada');
    const token = await connectAgent(t, person.cookie, 'wiki:read');
    const ping = () =>
      fetch(`${t.url}/mcp`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
    expect((await ping()).status).not.toBe(401);

    const response = await patch(root, person.userId, { blocked: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ blockedAt: expect.any(String), sessions: 0 });
    expect((await t.request('GET', '/api/me', { cookie: person.cookie })).status).toBe(401);
    const login = await signIn(person.email);
    expect(login.status).toBe(403);
    expect(await login.json()).toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect((await ping()).status).toBe(401);

    expect((await patch(root, person.userId, { blocked: false })).status).toBe(200);
    expect((await signIn(person.email)).status).toBe(200);
    expect((await ping()).status).not.toBe(401);
  });

  it('dá e tira o admin; bloquear tira junto; ninguém mexe em si nem no admin do servidor', async () => {
    const helper = await t.signUp('Ajudante');
    expect((await patch(root, helper.userId, { admin: true })).status).toBe(200);
    expect((await me(helper)).admin).toBe(true);
    expect((await find(helper.email))?.admin).toBe('granted');

    expect((await patch(helper, root.userId, { blocked: true })).status).toBe(409);
    expect((await patch(helper, root.userId, { admin: false })).status).toBe(409);
    expect((await patch(helper, helper.userId, { admin: false })).status).toBe(409);

    await patch(root, helper.userId, { blocked: true });
    expect((await patch(root, helper.userId, { admin: true })).status).toBe(409);
    await patch(root, helper.userId, { blocked: false });
    expect((await find(helper.email))?.admin).toBeNull();
    expect((await patch(root, 'nao-existe', { admin: true })).status).toBe(404);
    expect((await patch(root, helper.userId, {})).status).toBe(400);
    expect((await patch(root, helper.userId, { admin: true, blocked: true })).status).toBe(400);
  });

  it('encerra as sessões sem bloquear', async () => {
    const person = await t.signUp('Perdeu o celular');
    const end = () =>
      t.request('DELETE', `/api/admin/users/${person.userId}/sessions`, { cookie: root.cookie });
    expect((await find(person.email))?.sessions).toBe(1);
    expect((await end()).status).toBe(204);
    expect((await t.request('GET', '/api/me', { cookie: person.cookie })).status).toBe(401);
    expect((await find(person.email))?.lastSeenAt).toBeNull();
    expect((await signIn(person.email)).status).toBe(200);
  });

  it('lista os workspaces sem dar acesso a eles', async () => {
    const owner = await t.signUp('Dona do Workspace');
    const slug = `adm-${owner.userId
      .slice(0, 8)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, 'x')}`;
    const created = (await (
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Empresa 100%', slug },
      })
    ).json()) as { id: string };
    const list = async (q: string) =>
      (await (
        await t.request('GET', `/api/admin/workspaces?q=${encodeURIComponent(q)}`, {
          cookie: root.cookie,
        })
      ).json()) as AdminList<AdminWorkspace>;

    expect((await list(slug)).items).toEqual([
      {
        id: created.id,
        name: 'Empresa 100%',
        slug,
        createdAt: expect.any(String),
        owners: ['Dona do Workspace'],
        members: 1,
        pages: 0,
      },
    ]);
    // Curinga do LIKE vale como texto.
    expect((await list('%_%_%')).total).toBe(0);
    const inside = await t.request('GET', `/api/workspaces/${created.id}/spaces`, {
      cookie: root.cookie,
    });
    expect(inside.status).toBe(404);
  });

  it('registra na auditoria da instalação, que não dá para alterar', async () => {
    const person = await t.signUp('Auditada');
    await patch(root, person.userId, { blocked: true });
    // Repetir não duplica o evento.
    await patch(root, person.userId, { blocked: true });
    const { instanceEvent } = schema;
    const events = await t.db
      .select()
      .from(instanceEvent)
      .where(eq(instanceEvent.targetId, person.userId));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: 'user.blocked', actorId: root.userId });
    await expect(
      t.db.execute(sql`update instance_event set action = 'x' where id = ${events[0]!.id}`),
    ).rejects.toThrow();
  });
});
