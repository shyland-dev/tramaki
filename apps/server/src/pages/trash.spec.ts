import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PageNode, Space, TrashItem } from '@tramaki/shared';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('lixeira (integração, ADR 0034)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let base: string;

  const call = async <T>(method: string, path: string, body?: unknown, cookie = owner.cookie) => {
    const response = await t.request(method, `${base}${path}`, { cookie, body });
    return {
      status: response.status,
      body: (response.status === 204 ? null : await response.json()) as T,
    };
  };
  const newSpace = async (name: string) =>
    (await call<Space>('POST', '/spaces', { name, slug: `s-${suffix()}` })).body;
  const newPage = async (spaceId: string, title: string, parentId?: string) =>
    (await call<PageNode>('POST', `/spaces/${spaceId}/pages`, { title, parentId })).body;
  const trash = async (cookie?: string) =>
    (await call<TrashItem[]>('GET', '/trash', undefined, cookie)).body;
  const titles = async (spaceId: string) =>
    (await call<PageNode[]>('GET', `/spaces/${spaceId}/pages`)).body.map((page) => page.title);
  const remove = (pageId: string) => call('DELETE', `/pages/${pageId}`);
  const restore = (pageId: string, cookie?: string) =>
    call<PageNode>('POST', `/trash/pages/${pageId}/restore`, undefined, cookie);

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

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const response = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `ws-${suffix()}` },
    });
    workspaceId = ((await response.json()) as { id: string }).id;
    base = `/api/workspaces/${workspaceId}`;
  });
  afterAll(() => t?.close());

  it('a página volta com as subpáginas que saíram com ela, e só com elas', async () => {
    const space = await newSpace('Guia');
    const root = await newPage(space.id, 'Instalação');
    const child = await newPage(space.id, 'Docker', root.id);
    await newPage(space.id, 'Volumes', child.id);
    const early = await newPage(space.id, 'Antiga', root.id);
    await remove(early.id);
    await remove(root.id);

    expect((await trash()).map(({ label, pages, deletedBy }) => [label, pages, deletedBy])).toEqual(
      [
        ['Instalação', 3, 'Dona'],
        ['Antiga', 1, 'Dona'],
      ],
    );
    expect((await restore(root.id)).status).toBe(200);
    expect((await titles(space.id)).sort()).toEqual(['Docker', 'Instalação', 'Volumes']);
    expect((await restore(root.id)).status).toBe(404);
    const back = await restore(early.id);
    expect(back.body.parentId).toBe(root.id);
    expect(await trash()).toEqual([]);
  });

  it('sem a página-mãe volta no topo, e com endereço novo se o antigo tem dono', async () => {
    const space = await newSpace('Guia');
    const root = await newPage(space.id, 'Mãe');
    const child = await newPage(space.id, 'Docker', root.id);
    await remove(child.id);
    await remove(root.id);
    await newPage(space.id, 'Docker');
    expect((await restore(child.id)).body).toMatchObject({ parentId: null, slug: 'docker-2' });
    await restore(root.id);
  });

  it('o space volta com as páginas dele; as excluídas antes continuam na lixeira', async () => {
    const space = await newSpace('Operação');
    const kept = await newPage(space.id, 'Plantão');
    const early = await newPage(space.id, 'Rascunho velho');
    await remove(early.id);
    await call('DELETE', `/spaces/${space.id}`);

    expect(await trash()).toMatchObject([{ type: 'space', label: 'Operação', pages: 1 }]);
    expect((await restore(kept.id)).status).toBe(409);
    expect((await call<Space>('POST', `/trash/spaces/${space.id}/restore`)).status).toBe(200);
    expect(await titles(space.id)).toEqual(['Plantão']);
    expect(await trash()).toMatchObject([{ type: 'page', label: 'Rascunho velho' }]);
    await restore(early.id);
  });

  it('a página publicada volta publicada', async () => {
    const space = await newSpace('Guia');
    const page = await newPage(space.id, 'Contrato');
    await call('POST', `/pages/${page.id}/revisions`, {
      baseRevisionId: null,
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    const request = await call<{ id: string }>('POST', `/pages/${page.id}/promotions`, {});
    await call('POST', `/promotions/${request.body.id}/approve`, {});
    await remove(page.id);
    expect(await trash()).toMatchObject([{ label: 'Contrato', published: 1 }]);
    expect((await call('GET', `/pages/${page.id}/production`)).status).toBe(404);
    await restore(page.id);
    expect((await call('GET', `/pages/${page.id}/production`)).status).toBe(200);
  });

  it('quem só lê não vê; quem edita não vê spaces excluídos nem páginas de space restrito', async () => {
    const viewer = await addMember('viewer');
    const editor = await addMember('editor');
    const space = await newSpace('Sigiloso');
    const page = await newPage(space.id, 'Salários');
    await call('PUT', `/spaces/${space.id}/access`, { restricted: true, userIds: [] });
    await remove(page.id);
    const other = await newSpace('Vazio');
    await call('DELETE', `/spaces/${other.id}`);

    expect((await call('GET', '/trash', undefined, viewer.cookie)).status).toBe(403);
    expect(await trash(editor.cookie)).toEqual([]);
    expect((await restore(page.id, editor.cookie)).status).toBe(404);
    expect((await restore(page.id, viewer.cookie)).status).toBe(403);
    expect(
      (await call('POST', `/trash/spaces/${other.id}/restore`, undefined, editor.cookie)).status,
    ).toBe(403);
    expect((await trash()).map((item) => item.label).sort()).toEqual(['Salários', 'Vazio']);
  });
});
