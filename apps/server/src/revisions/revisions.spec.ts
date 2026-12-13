import { randomBytes } from 'node:crypto';
import { eq, schema, sql } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (text: string) => ({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Corpo', marks: [{ type: 'bold' }] }] },
  ],
});

describe.skipIf(!hasDatabase)('revisões de Staging (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let base: string;

  async function newPage() {
    const space = await t.request('POST', `${base}/spaces`, {
      cookie: owner.cookie,
      body: { name: 'Guia', slug: `s-${suffix()}` },
    });
    const { id: spaceId } = (await space.json()) as { id: string };
    const created = await t.request('POST', `${base}/spaces/${spaceId}/pages`, {
      cookie: owner.cookie,
      body: { title: 'Instalação' },
    });
    return ((await created.json()) as { id: string }).id;
  }

  const save = (pageId: string, body: unknown, cookie = owner.cookie) =>
    t.request('POST', `${base}/pages/${pageId}/revisions`, { cookie, body });

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const ws = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `ws-${suffix()}` },
    });
    base = `/api/workspaces/${((await ws.json()) as { id: string }).id}`;
  });
  afterAll(() => t?.close());

  it('página nova começa sem revisão; salvar gera a #1 com Markdown e autor', async () => {
    const pageId = await newPage();
    const empty = (await (
      await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: owner.cookie })
    ).json()) as {
      revision: unknown;
    };
    expect(empty.revision).toBeNull();

    const response = await save(pageId, { content: doc('Olá'), baseRevisionId: null });
    expect(response.status).toBe(201);
    const revision = (await response.json()) as {
      number: number;
      origin: string;
      contentMd: string;
      author: { name: string };
    };
    expect(revision).toMatchObject({ number: 1, origin: 'manual', author: { name: 'Dona' } });
    expect(revision.contentMd).toBe('# Olá\n\n**Corpo**\n');
  });

  it('numera em sequência e recusa salvar sobre uma versão antiga (409)', async () => {
    const pageId = await newPage();
    const first = (await (
      await save(pageId, { content: doc('v1'), baseRevisionId: null })
    ).json()) as {
      id: string;
    };
    const second = await save(pageId, { content: doc('v2'), baseRevisionId: first.id });
    expect(((await second.json()) as { number: number }).number).toBe(2);

    // Alguém que abriu a v1 tenta salvar depois da v2.
    const stale = await save(pageId, { content: doc('v1 editada'), baseRevisionId: first.id });
    expect(stale.status).toBe(409);
    // O 409 diz qual é a revisão nova e quem salvou, para a tela mostrar o diff.
    expect(await stale.json()).toMatchObject({
      code: 'stale_revision',
      latest: { number: 2, author: { name: 'Dona' } },
    });
    // E quem nunca viu revisão nenhuma também.
    expect((await save(pageId, { content: doc('x'), baseRevisionId: null })).status).toBe(409);

    const list = (await (
      await t.request('GET', `${base}/pages/${pageId}/revisions`, { cookie: owner.cookie })
    ).json()) as {
      number: number;
    }[];
    expect(list.map((r) => r.number)).toEqual([2, 1]);
  });

  it('diff entre revisões: linhas do Markdown, com a página vazia como início', async () => {
    const pageId = await newPage();
    const first = (await (
      await save(pageId, { content: doc('v1'), baseRevisionId: null })
    ).json()) as { id: string };
    await save(pageId, { content: doc('v2'), baseRevisionId: first.id });

    const diff = (await (
      await t.request('GET', `${base}/pages/${pageId}/diff?from=${first.id}`, {
        cookie: owner.cookie,
      })
    ).json()) as { from: { number: number }; to: { number: number }; lines: unknown[] };
    expect(diff).toMatchObject({ from: { number: 1 }, to: { number: 2 }, added: 1, removed: 1 });
    expect(diff.lines).toEqual([
      { type: 'removed', text: '# v1' },
      { type: 'added', text: '# v2' },
      { type: 'same', text: '' },
      { type: 'same', text: '**Corpo**' },
    ]);

    const fromEmpty = (await (
      await t.request('GET', `${base}/pages/${pageId}/diff?to=${first.id}`, {
        cookie: owner.cookie,
      })
    ).json()) as { from: null; added: number; removed: number };
    expect(fromEmpty).toMatchObject({ from: null, added: 3, removed: 0 });

    const noRevisions = await t.request('GET', `${base}/pages/${await newPage()}/diff`, {
      cookie: owner.cookie,
    });
    expect(noRevisions.status).toBe(404);
  });

  it('salvamentos simultâneos sobre a mesma base: só um passa', async () => {
    const pageId = await newPage();
    const results = await Promise.all(
      [1, 2, 3].map((n) => save(pageId, { content: doc(`paralelo ${n}`), baseRevisionId: null })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it('recusa documento fora do schema do editor (400)', async () => {
    const pageId = await newPage();
    const bad = await save(pageId, {
      content: { type: 'doc', content: [{ type: 'script', text: 'alert(1)' }] },
      baseRevisionId: null,
    });
    expect(bad.status).toBe(400);
    expect(
      (await save(pageId, { content: { type: 'paragraph' }, baseRevisionId: null })).status,
    ).toBe(400);
  });

  it('viewer lê mas não salva; estranho recebe 404', async () => {
    const pageId = await newPage();
    const viewer = await t.signUp('Leitora');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: viewer.email, role: 'viewer', organizationId: base.split('/').pop() },
    });
    const { id } = (await invite.json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: viewer.cookie,
      body: { invitationId: id },
    });
    expect(
      (await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: viewer.cookie })).status,
    ).toBe(200);
    expect(
      (await save(pageId, { content: doc('x'), baseRevisionId: null }, viewer.cookie)).status,
    ).toBe(403);

    const stranger = await t.signUp('Estranho');
    expect(
      (await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: stranger.cookie }))
        .status,
    ).toBe(404);
  });

  it('links entre páginas: rótulo atualizado, backlinks e nada de outro workspace', async () => {
    const source = await newPage();
    const target = await newPage();
    await t.request('PATCH', `${base}/pages/${target}`, {
      cookie: owner.cookie,
      body: { title: 'Deploy no Pi' },
    });
    // Página de outro workspace: o link não pode vazar o título nem entrar nos backlinks.
    const other = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Outro', slug: `ws-${suffix()}` },
    });
    const otherBase = `/api/workspaces/${((await other.json()) as { id: string }).id}`;
    const otherSpace = (await (
      await t.request('POST', `${otherBase}/spaces`, {
        cookie: owner.cookie,
        body: { name: 'X', slug: `s-${suffix()}` },
      })
    ).json()) as { id: string };
    const foreign = (await (
      await t.request('POST', `${otherBase}/spaces/${otherSpace.id}/pages`, {
        cookie: owner.cookie,
        body: { title: 'Segredo' },
      })
    ).json()) as { id: string };

    const link = (pageId: string, label: string) => ({
      type: 'pageLink',
      attrs: { pageId, label },
    });
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [link(target, 'velho'), link(foreign.id, 'x'), link(source, 'eu')],
        },
      ],
    };
    const saved = (await (await save(source, { content, baseRevisionId: null })).json()) as {
      id: string;
      contentMd: string;
    };
    expect(saved.contentMd).toBe('[[Deploy no Pi]][[x]][[Instalação]]\n');

    const backlinks = async (pageId: string) =>
      (
        (await (
          await t.request('GET', `${base}/pages/${pageId}/backlinks`, { cookie: owner.cookie })
        ).json()) as { id: string }[]
      ).map((page) => page.id);
    expect(await backlinks(target)).toEqual([source]);
    // Link para si mesma não vira backlink.
    expect(await backlinks(source)).toEqual([]);

    // Excluir a origem tira o backlink; a lista geral de páginas não mostra a excluída.
    await t.request('DELETE', `${base}/pages/${source}`, { cookie: owner.cookie });
    expect(await backlinks(target)).toEqual([]);
    const all = (await (
      await t.request('GET', `${base}/pages`, { cookie: owner.cookie })
    ).json()) as { id: string }[];
    expect(all.map((page) => page.id)).toContain(target);
    expect(all.map((page) => page.id)).not.toContain(source);
  });

  it('nova revisão sem o link remove o backlink', async () => {
    const source = await newPage();
    const target = await newPage();
    const withLink = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'pageLink', attrs: { pageId: target, label: '' } }],
        },
      ],
    };
    const first = (await (
      await save(source, { content: withLink, baseRevisionId: null })
    ).json()) as {
      id: string;
    };
    const list = () =>
      t
        .request('GET', `${base}/pages/${target}/backlinks`, { cookie: owner.cookie })
        .then(async (r) => ((await r.json()) as unknown[]).length);
    expect(await list()).toBe(1);
    await save(source, { content: doc('sem link'), baseRevisionId: first.id });
    expect(await list()).toBe(0);
  });

  it('o banco bloqueia UPDATE e DELETE diretos em revisões (append-only)', async () => {
    const pageId = await newPage();
    await save(pageId, { content: doc('imutável'), baseRevisionId: null });
    const { revision } = schema;
    await expect(
      t.db.update(revision).set({ contentMd: 'adulterado' }).where(eq(revision.pageId, pageId)),
    ).rejects.toThrow();
    await expect(t.db.delete(revision).where(eq(revision.pageId, pageId))).rejects.toThrow();

    // Apagar a página (cascade da FK) continua funcionando.
    await t.db.execute(sql`delete from ${schema.page} where ${schema.page.id} = ${pageId}`);
    const left = await t.db.select().from(revision).where(eq(revision.pageId, pageId));
    expect(left).toHaveLength(0);
  });
});
