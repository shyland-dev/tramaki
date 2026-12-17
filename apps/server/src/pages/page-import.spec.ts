import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { notionExport } from '../testing/notion-fixture.js';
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

  it('importa o export do Notion: árvore, links, tabela do banco e avisos', async () => {
    const response = await t.request('POST', `${base}/spaces/${spaceId}/import/notion`, {
      cookie: owner.cookie,
      zip: notionExport(),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      pages: 4,
      attached: 1,
      images: 0,
      files: 1,
      asText: 0,
    });

    const pages = (await (
      await t.request('GET', `${base}/pages`, { cookie: owner.cookie })
    ).json()) as (Created & { parentId: string | null })[];
    const byTitle = new Map(pages.map((page) => [page.title, page]));
    const guide = byTitle.get('Guia')!;
    const tasks = byTitle.get('Tarefas')!;
    expect(guide.parentId).toBeNull();
    // Outro teste já criou uma "Instalação" no topo do space.
    const install = pages.filter((page) => page.title === 'Instalação');
    expect(install.map((page) => page.parentId)).toContain(guide.id);
    expect(byTitle.get('Comprar')!.parentId).toBe(tasks.id);

    const { revision } = await staging(guide.id);
    expect(revision?.origin).toBe('import');
    const image = /Veja \[\[Instalação\]\] e\n\n!\[logo\]\((\S+)\)/.exec(revision!.contentMd);
    const logo = await t.request('GET', image![1]!, { cookie: owner.cookie });
    expect(logo.headers.get('content-type')).toBe('image/png');
    expect(JSON.stringify(revision?.content)).toContain(
      `"pageId":"${byTitle.get('Instalação')!.id}"`,
    );
    expect((await staging(tasks.id)).revision?.contentMd).toContain('[[Comprar]]');
  });

  it('import do Notion sem arquivo ou com arquivo que não é zip é recusado', async () => {
    const path = `${base}/spaces/${spaceId}/import/notion`;
    expect((await t.request('POST', path, { cookie: owner.cookie })).status).toBe(400);
    const notZip = await t.request('POST', path, {
      cookie: owner.cookie,
      zip: Buffer.from('não é zip'),
    });
    expect(notZip.status).toBe(400);
  });

  it('lote vazio é recusado', async () => {
    const response = await post(`/spaces/${spaceId}/import`, { files: [] });
    expect(response.status).toBe(400);
  });
});
