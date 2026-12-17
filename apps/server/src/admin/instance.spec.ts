import type {
  AdminList,
  AuthConfig,
  InstanceEvent,
  InstanceSettings,
  InstanceStatus,
  Me,
} from '@tramaki/shared';
import { schema } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp, uniqueEmail } from '../testing/test-app.js';

describe.skipIf(!hasDatabase)('regras e estado da instalação (integração)', () => {
  let t: TestApp;
  let root: Awaited<ReturnType<TestApp['signUp']>>;
  const second = uniqueEmail('segunda');

  const json = async <T>(path: string, cookie?: string) =>
    (await (await t.request('GET', path, { cookie })).json()) as T;
  const set = (body: unknown) =>
    t.request('PATCH', '/api/admin/settings', { cookie: root.cookie, body });
  const signUp = (email: string) =>
    t.request('POST', '/api/auth/sign-up/email', {
      body: { name: 'Nova', email, password: 'senha-segura-123' },
    });
  const create = (cookie: string, slug: string) =>
    t.request('POST', '/api/auth/organization/create', { cookie, body: { name: slug, slug } });

  beforeAll(async () => {
    const email = uniqueEmail('root');
    // As regras valem para a instalação toda: banco próprio, para não barrar os outros testes.
    t = await createTestApp({ isolated: true, adminEmails: [email, second] });
    root = await t.signUp('Dona Raiz', email);
  }, 60_000);
  afterAll(() => t?.close());

  it('começa aberto, e só admin da instalação vê e muda', async () => {
    const common = await t.signUp('Comum');
    expect(await json<InstanceSettings>('/api/admin/settings', root.cookie)).toEqual({
      signup: 'open',
      workspaceCreation: 'everyone',
    });
    for (const path of ['settings', 'status', 'events'])
      expect((await t.request('GET', `/api/admin/${path}`, { cookie: common.cookie })).status).toBe(
        403,
      );
    expect(
      (
        await t.request('PATCH', '/api/admin/settings', {
          cookie: common.cookie,
          body: { signup: 'invite' },
        })
      ).status,
    ).toBe(403);
    expect((await set({ signup: 'fechado' })).status).toBe(400);
    expect((await set({})).status).toBe(400);
  });

  it('estado do backup: nenhum, bom, falha depois do bom e atrasado', async () => {
    const backup = async () =>
      (await json<InstanceStatus>('/api/admin/status', root.cookie)).backup;
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    const add = (row: Partial<typeof schema.instanceBackup.$inferInsert>) =>
      t.db.insert(schema.instanceBackup).values({ seconds: 1, ...row });
    expect(await backup()).toBeNull();

    await add({ error: 'pg_dump: sem espaço', createdAt: ago(60) });
    expect(await backup()).toMatchObject({
      last: null,
      late: true,
      failure: { error: 'pg_dump: sem espaço' },
    });
    await add({ file: 'a.dump', sizeBytes: 2048, pages: 3, createdAt: ago(50) });
    expect(await backup()).toMatchObject({ failure: null, late: true, last: { pages: 3 } });
    await add({ file: 'b.dump', sizeBytes: 4096, pages: 4, createdAt: ago(2) });
    expect(await backup()).toMatchObject({ late: false, last: { file: 'b.dump' } });
    await add({ error: 'restauração: corrompido', createdAt: ago(1) });
    expect(await backup()).toMatchObject({
      late: false,
      failure: { error: 'restauração: corrompido' },
    });
  });

  it('só por convite: recusa estranhos, aceita convidados e ADMIN_EMAILS', async () => {
    const workspace = (await (await create(root.cookie, 'convites')).json()) as { id: string };
    expect(await (await set({ signup: 'invite' })).json()).toMatchObject({ signup: 'invite' });
    expect((await json<AuthConfig>('/api/auth-config')).signup).toBe('invite');

    const refused = await signUp(uniqueEmail());
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'SIGNUP_INVITE_ONLY' });

    const invited = uniqueEmail('convidada');
    await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: root.cookie,
      body: { email: invited, role: 'editor', organizationId: workspace.id },
    });
    expect((await signUp(invited)).status).toBe(200);

    // Convite vencido não abre a porta.
    const late = uniqueEmail('atrasada');
    await t.db.insert(schema.invitation).values({
      id: 'convite-vencido',
      workspaceId: workspace.id,
      email: late,
      role: 'editor',
      status: 'pending',
      expiresAt: new Date(Date.now() - 1000),
      inviterId: root.userId,
    });
    expect((await signUp(late)).status).toBe(403);
    expect((await signUp(second)).status).toBe(200);

    // Quem já tem conta continua entrando.
    const login = await t.request('POST', '/api/auth/sign-in/email', {
      body: { email: root.email, password: 'senha-segura-123' },
    });
    expect(login.status).toBe(200);
    await set({ signup: 'open' });
    expect((await signUp(uniqueEmail())).status).toBe(200);
  });

  it('criação de workspace só por admins da instalação', async () => {
    const common = await t.signUp('Comum');
    const me = () => json<Me>('/api/me', common.cookie);
    expect((await me()).canCreateWorkspaces).toBe(true);
    await set({ workspaceCreation: 'admins' });
    expect((await me()).canCreateWorkspaces).toBe(false);
    expect((await create(common.cookie, 'da-comum')).status).toBe(403);
    expect((await create(root.cookie, 'da-raiz')).status).toBe(200);
    await set({ workspaceCreation: 'everyone' });
    expect((await create(common.cookie, 'da-comum')).status).toBe(200);
  });

  it('a auditoria mostra quem mudou, de quê para quê, e ignora o que não mudou', async () => {
    const before = await json<AdminList<InstanceEvent>>('/api/admin/events', root.cookie);
    await set({ signup: 'open' });
    const after = await json<AdminList<InstanceEvent>>('/api/admin/events', root.cookie);
    expect(after.total).toBe(before.total);
    expect(after.items).toContainEqual(
      expect.objectContaining({
        action: 'settings.updated',
        actor: { id: root.userId, name: 'Dona Raiz' },
        target: { type: 'setting', id: 'signup', label: 'signup' },
        data: { from: 'open', to: 'invite' },
      }),
    );
  });

  it('estado do servidor com contagens e sem segredos', async () => {
    const response = await t.request('GET', '/api/admin/status', { cookie: root.cookie });
    const text = await response.text();
    const status = JSON.parse(text) as InstanceStatus;
    expect(status).toMatchObject({
      version: 'dev',
      latest: null,
      features: { email: false, mcp: true, sso: true, semanticSearch: false },
    });
    expect(status.counts.workspaces).toBe(3);
    expect(status.counts.users).toBeGreaterThan(3);
    expect(status.database.sizeBytes).toBeGreaterThan(0);
    expect(status.database.version).toMatch(/^\d+/);
    expect(text).not.toContain('postgres://');
  });
});
