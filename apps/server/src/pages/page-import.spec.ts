import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

interface Created {
  id: string;
  title: string;
  slug: string;
}
interface Staging {
  revision: { origin: string; contentMd: string; content: unknown } | null;
}

describe.skipIf(!hasDatabase)('importar .md (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let base: string;
  let spaceId: string;

  const post = (path: string, body: unknown, cookie = owner.cookie) =>
    t.request('POST', `${base}${path}`, { cookie, body });
  const staging = async (pageId: string) =>
    (await (
      await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: owner.cookie })
    ).json()) as Staging;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const response = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `ws-${suffix()}` },
    });
    workspaceId = ((await response.json()) as { id: string }).id;
    base = `/api/workspaces/${workspaceId}`;
    const space = await post('/spaces', { name: 'Guia', slug: `space-${suffix()}` });
    spaceId = ((await space.json()) as { id: string }).id;
  });
  afterAll(() => t?.close());

  it('cria uma página por arquivo, com o conteúdo numa revisão de origem import', async () => {
    const response = await post(`/spaces/${spaceId}/import`, {
      files: [
        { name: 'Instalação.md', markdown: '# Instalação\n\nRode `pnpm i`.\n\nVeja [[Uso]].' },
        { name: 'notas/Uso.markdown', markdown: 'Abra o app.' },
      ],
    });
    expect(response.status).toBe(201);
    const [install, usage] = (await response.json()) as Created[];
    expect([install!.title, usage!.title]).toEqual(['Instalação', 'Uso']);

    const { revision } = await staging(install!.id);
    expect(revision?.origin).toBe('import');
    // O `# Instalação` repetia o título e saiu; o [[Uso]] virou link para a página do mesmo lote.
    expect(revision?.contentMd).toBe('Rode `pnpm i`.\n\nVeja [[Uso]].\n');
    expect(JSON.stringify(revision?.content)).toContain(`"pageId":"${usage!.id}"`);
  });

  it('não repete slug: arquivo com o título de uma página existente ganha sufixo', async () => {
    await post(`/spaces/${spaceId}/pages`, { title: 'Repetida' });
    const response = await post(`/spaces/${spaceId}/import`, {
      files: [
        { name: 'Repetida.md', markdown: 'a' },
        { name: 'Repetida.md', markdown: 'b' },
      ],
    });
    expect(response.status).toBe(201);
    const pages = (await response.json()) as Created[];
    expect(pages.map((page) => page.slug)).toEqual(['repetida-2', 'repetida-3']);
  });

  it('quem só lê não importa', async () => {
    const viewer = await t.signUp('Leitora');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: viewer.email, role: 'viewer', organizationId: workspaceId },
    });
    const { id } = (await invite.json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: viewer.cookie,
      body: { invitationId: id },
    });
    const response = await post(
      `/spaces/${spaceId}/import`,
      { files: [{ name: 'x.md', markdown: 'x' }] },
      viewer.cookie,
    );
    expect(response.status).toBe(403);
  });

  it('lote vazio é recusado', async () => {
    const response = await post(`/spaces/${spaceId}/import`, { files: [] });
    expect(response.status).toBe(400);
  });
});
