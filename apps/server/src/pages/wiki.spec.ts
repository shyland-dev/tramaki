import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('spaces e páginas (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let base: string;

  async function createWorkspace(cookie: string) {
    const response = await t.request('POST', '/api/auth/organization/create', {
      cookie,
      body: { name: 'Docs', slug: `ws-${suffix()}` },
    });
    return ((await response.json()) as { id: string }).id;
  }

  async function addMember(role: string) {
    const person = await t.signUp(role);
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: person.email, role, organizationId: workspaceId },
    });
    const { id } = (await invite.json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: person.cookie,
      body: { invitationId: id },
    });
    return person;
  }

  const post = (path: string, body: unknown, cookie = owner.cookie) =>
    t.request('POST', `${base}${path}`, { cookie, body });
  const get = (path: string, cookie = owner.cookie) =>
    t.request('GET', `${base}${path}`, { cookie });

  async function createSpace(name = 'Guia') {
    const response = await post('/spaces', { name, slug: `space-${suffix()}` });
    expect(response.status).toBe(201);
    return ((await response.json()) as { id: string }).id;
  }

  async function createPage(spaceId: string, title: string, parentId?: string) {
    const response = await post(`/spaces/${spaceId}/pages`, { title, parentId });
    expect(response.status).toBe(201);
    return (await response.json()) as { id: string; slug: string; position: number };
  }

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    workspaceId = await createWorkspace(owner.cookie);
    base = `/api/workspaces/${workspaceId}`;
  });
  afterAll(() => t?.close());

  it('cria space e páginas em árvore, com slug gerado e posição no fim', async () => {
    const spaceId = await createSpace();
    const root = await createPage(spaceId, 'Instalação Rápida');
    expect(root.slug).toBe('instalacao-rapida');
    const first = await createPage(spaceId, 'Docker', root.id);
    const second = await createPage(spaceId, 'Manual', root.id);
    expect([first.position, second.position]).toEqual([0, 1]);

    const list = (await (await get(`/spaces/${spaceId}/pages`)).json()) as {
      id: string;
      parentId: string | null;
    }[];
    expect(list).toHaveLength(3);
    expect(list.find((p) => p.id === first.id)?.parentId).toBe(root.id);
  });

  it('slug é único por space (409), mas pode repetir em outro space', async () => {
    const a = await createSpace('A');
    const b = await createSpace('B');
    await createPage(a, 'Início');
    const duplicate = await post(`/spaces/${a}/pages`, { title: 'Início' });
    expect(duplicate.status).toBe(409);
    expect((await post(`/spaces/${b}/pages`, { title: 'Início' })).status).toBe(201);
  });

  it('soft delete remove a subárvore da listagem e libera o slug', async () => {
    const spaceId = await createSpace();
    const root = await createPage(spaceId, 'Raiz');
    const child = await createPage(spaceId, 'Filha', root.id);
    const removed = await t.request('DELETE', `${base}/pages/${root.id}`, { cookie: owner.cookie });
    expect(removed.status).toBe(204);
    expect((await get(`/pages/${child.id}`)).status).toBe(404);
    expect(await (await get(`/spaces/${spaceId}/pages`)).json()).toEqual([]);
    expect((await post(`/spaces/${spaceId}/pages`, { title: 'Raiz' })).status).toBe(201);
  });

  it('recusa mover a página para dentro dela mesma', async () => {
    const spaceId = await createSpace();
    const root = await createPage(spaceId, 'Pai');
    const child = await createPage(spaceId, 'Filho', root.id);
    const moved = await t.request('PATCH', `${base}/pages/${root.id}`, {
      cookie: owner.cookie,
      body: { parentId: child.id },
    });
    expect(moved.status).toBe(400);
    const ok = await t.request('PATCH', `${base}/pages/${child.id}`, {
      cookie: owner.cookie,
      body: { parentId: null, title: 'Agora na raiz' },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { parentId: string | null }).parentId).toBeNull();
  });

  it('valida a entrada (400)', async () => {
    const spaceId = await createSpace();
    expect((await post(`/spaces/${spaceId}/pages`, { title: '' })).status).toBe(400);
    expect((await post('/spaces', { name: 'X', slug: 'Slug Ruim' })).status).toBe(400);
  });

  it('viewer lê mas não escreve; editor não exclui space', async () => {
    const spaceId = await createSpace();
    const viewer = await addMember('viewer');
    expect((await get(`/spaces/${spaceId}/pages`, viewer.cookie)).status).toBe(200);
    expect((await post(`/spaces/${spaceId}/pages`, { title: 'Nope' }, viewer.cookie)).status).toBe(
      403,
    );
    const editor = await addMember('editor');
    expect((await post(`/spaces/${spaceId}/pages`, { title: 'Sim' }, editor.cookie)).status).toBe(
      201,
    );
    const remove = await t.request('DELETE', `${base}/spaces/${spaceId}`, {
      cookie: editor.cookie,
    });
    expect(remove.status).toBe(403);
  });

  it('escopo por workspace: outro workspace não enxerga nem usa os dados', async () => {
    const spaceId = await createSpace();
    const page = await createPage(spaceId, 'Secreta');
    const stranger = await t.signUp('Estranho');
    expect((await get(`/spaces/${spaceId}/pages`, stranger.cookie)).status).toBe(404);

    // Membro de outro workspace tentando usar ids deste pela URL do workspace dele.
    const otherId = await createWorkspace(stranger.cookie);
    const other = `/api/workspaces/${otherId}`;
    const read = await t.request('GET', `${other}/pages/${page.id}`, { cookie: stranger.cookie });
    expect(read.status).toBe(404);
    const write = await t.request('POST', `${other}/spaces/${spaceId}/pages`, {
      cookie: stranger.cookie,
      body: { title: 'Invasão' },
    });
    expect(write.status).toBe(404);
  });
});
