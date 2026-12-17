import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeGitHost } from '../testing/git.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import type { GitHubApp } from './github-app.js';

/** GitHub falso: a instalação 42 é da conta "acme" e só quem tem o code "ok" acessa. */
const fakeGitHub: GitHubApp = {
  installUrl: (state) => `https://github.com/apps/tramaki-test/installations/new?state=${state}`,
  verifyInstallation: async (code, installationId) =>
    code === 'ok' && installationId === '42' ? 'acme' : null,
  installationToken: async () => 'token',
  details: async (_installation, ref) =>
    ref.repo === 'privado'
      ? null
      : {
          title: `Título de ${ref.ref}`,
          state: ref.kind === 'pull' ? 'merged' : 'open',
          person: 'ana',
        },
  git: () => new FakeGitHost(),
};

describe.skipIf(!hasDatabase)('integração com o GitHub (ADR 0019)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let editor: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let slug: string;

  beforeAll(async () => {
    t = await createTestApp({ githubApp: fakeGitHub });
    owner = await t.signUp('Dona');
    slug = `gh-${randomBytes(4).toString('hex')}`;
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
    editor = await t.signUp('Editor');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: editor.email, role: 'editor', organizationId: workspaceId },
    });
    const { id } = (await invite.json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: editor.cookie,
      body: { invitationId: id },
    });
  });
  afterAll(() => t?.close());

  const base = () => `/api/workspaces/${workspaceId}/integrations`;
  const list = async (cookie: string) =>
    (await (await t.request('GET', base(), { cookie })).json()) as {
      provider: string;
      available: boolean;
      connection: { account: string; connectedBy: string } | null;
    }[];
  const startInstall = async (cookie: string) =>
    t.request('POST', `${base()}/github/install`, { cookie });
  /** A volta do GitHub; devolve o destino do redirect. */
  const setup = async (cookie: string, query: Record<string, string>) => {
    const response = await fetch(
      `${t.url}/api/integrations/github/setup?${new URLSearchParams(query).toString()}`,
      { headers: { cookie }, redirect: 'manual' },
    );
    expect(response.status).toBe(302);
    return response.headers.get('location');
  };
  const stateFrom = async (cookie: string) => {
    const { url } = (await (await startInstall(cookie)).json()) as { url: string };
    return new URL(url).searchParams.get('state')!;
  };

  it('todo membro vê o GitHub disponível e ainda não conectado', async () => {
    expect(await list(editor.cookie)).toEqual([
      { provider: 'github', available: true, connection: null },
      { provider: 'gitlab', available: false, connection: null },
      { provider: 'jira', available: false, connection: null },
      { provider: 'bitbucket', available: false, connection: null },
    ]);
  });

  it('só admin e owner começam a instalação', async () => {
    expect((await startInstall(editor.cookie)).status).toBe(403);
    expect((await startInstall(owner.cookie)).status).toBe(201);
  });

  it('recusa a volta de outra pessoa ou de quem não tem acesso à instalação', async () => {
    const state = await stateFrom(owner.cookie);
    expect(await setup(editor.cookie, { installation_id: '42', code: 'ok', state })).toBe(
      `/w/${slug}/integrations?github=denied`,
    );
    // Número de instalação de outra conta: o GitHub não confirma o acesso.
    expect(await setup(owner.cookie, { installation_id: '7', code: 'ok', state })).toBe(
      `/w/${slug}/integrations?github=denied`,
    );
    expect(await setup(owner.cookie, { installation_id: '42', code: 'ok', state: 'x.y' })).toBe(
      '/',
    );
    expect((await list(owner.cookie))[0]!.connection).toBeNull();
  });

  const preview = async (cookie: string, url: string) =>
    t.request('GET', `${base()}/preview?url=${encodeURIComponent(url)}`, { cookie });

  it('sem conexão, o cartão sai simples; URL de fora dos provedores é recusada', async () => {
    const response = await preview(editor.cookie, 'https://github.com/acme/app/issues/3');
    expect(await response.json()).toMatchObject({ ref: 'acme/app#3', available: false });
    expect((await preview(editor.cookie, 'https://example.com/a/b/issues/3')).status).toBe(400);
  });

  it('conecta, registra na atividade e desconecta', async () => {
    const state = await stateFrom(owner.cookie);
    expect(await setup(owner.cookie, { installation_id: '42', code: 'ok', state })).toBe(
      `/w/${slug}/integrations?github=connected`,
    );
    const [github] = await list(editor.cookie);
    expect(github!.connection).toMatchObject({ account: 'acme', connectedBy: 'Dona' });

    // Conectado: o cache do cartão simples foi esquecido e agora vem título e estado.
    expect(
      await (await preview(editor.cookie, 'https://github.com/acme/app/issues/3')).json(),
    ).toMatchObject({ available: true, title: 'Título de acme/app#3', state: 'open' });
    expect(
      await (await preview(editor.cookie, 'https://github.com/acme/app/pull/9?x=1')).json(),
    ).toMatchObject({ url: 'https://github.com/acme/app/pull/9', state: 'merged', person: 'ana' });
    // Repositório fora da instalação.
    expect(
      await (await preview(editor.cookie, 'https://github.com/acme/privado/issues/1')).json(),
    ).toMatchObject({ available: false });

    const activity = (await (
      await t.request('GET', `/api/workspaces/${workspaceId}/activity`, { cookie: owner.cookie })
    ).json()) as { action: string }[];
    expect(activity.map((event) => event.action)).toContain('integration.connected');

    expect((await t.request('DELETE', `${base()}/github`, { cookie: editor.cookie })).status).toBe(
      403,
    );
    expect((await t.request('DELETE', `${base()}/github`, { cookie: owner.cookie })).status).toBe(
      204,
    );
    expect((await list(owner.cookie))[0]!.connection).toBeNull();
    expect((await t.request('DELETE', `${base()}/github`, { cookie: owner.cookie })).status).toBe(
      404,
    );
  });
});
