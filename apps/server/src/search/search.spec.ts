import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type { PageNode, PromotionRequest, SearchHit } from '@tramaki/shared';
import { toMarkdown } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestApp,
  hasDatabase,
  TEST_COLLAB_SECRET,
  type TestApp,
} from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (...paragraphs: string[]) => ({
  type: 'doc',
  content: paragraphs.map((value) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: value }],
  })),
});

describe.skipIf(!hasDatabase)('busca (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let base: string;
  let install: PageNode;
  let drafts: PageNode;

  const post = (path: string, body: unknown = {}) =>
    t.request('POST', `${base}${path}`, { cookie: owner.cookie, body });
  const search = async (q: string, stage = 'staging', cookie = owner.cookie) => {
    const response = await t.request('GET', `${base}/search?${new URLSearchParams({ q, stage })}`, {
      cookie,
    });
    return { status: response.status, hits: (await response.json()) as SearchHit[] };
  };

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const ws = (await (
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Busca', slug: `busca-${suffix()}` },
      })
    ).json()) as { id: string };
    base = `/api/workspaces/${ws.id}`;
    const space = (await (
      await post('/spaces', { name: 'Guia', slug: `s-${suffix()}` })
    ).json()) as {
      id: string;
    };
    install = (await (
      await post(`/spaces/${space.id}/pages`, { title: 'Instalação no Windows' })
    ).json()) as PageNode;
    await post(`/pages/${install.id}/revisions`, {
      content: doc('Baixe o instalador.', 'Depois configure o proxy corporativo.'),
      baseRevisionId: null,
    });
    const promotion = (await (
      await post(`/pages/${install.id}/promotions`)
    ).json()) as PromotionRequest;
    await post(`/promotions/${promotion.id}/approve`);
    // Depois de publicada, o Staging muda: a Produção continua com o texto antigo.
    const [head] = await t.db
      .select({ id: schema.revision.id })
      .from(schema.revision)
      .where(eq(schema.revision.pageId, install.id));
    await post(`/pages/${install.id}/revisions`, {
      content: doc('Baixe o instalador.', 'Agora sem proxy: use a VPN.'),
      baseRevisionId: head!.id,
    });

    // Página só com rascunho de sessão (sem revisão).
    drafts = (await (
      await post(`/spaces/${space.id}/pages`, { title: 'Notas da reunião' })
    ).json()) as PageNode;
    const session = (await (await post(`/pages/${drafts.id}/session`)).json()) as { id: string };
    const draft = doc('Decidimos migrar o banco em janeiro.');
    await t.db
      .update(schema.collabSession)
      .set({ contentJson: draft, contentMd: toMarkdown(draft), updatedAt: new Date() })
      .where(eq(schema.collabSession.id, session.id));
    await fetch(`${t.url}/api/internal/collab/sessions/${session.id}/close`, {
      method: 'POST',
      headers: { 'x-tramaki-collab-secret': TEST_COLLAB_SECRET },
    });
  });
  afterAll(() => t?.close());

  it('acha pelo título e pelo conteúdo, sem acento e por prefixo', async () => {
    expect((await search('instalacao')).hits.map((hit) => hit.pageId)).toEqual([install.id]);
    const { hits } = await search('VPN');
    expect(hits).toEqual([
      {
        pageId: install.id,
        spaceId: install.spaceId,
        title: 'Instalação no Windows',
        snippet: 'Agora sem proxy: use a VPN.',
      },
    ]);
    expect((await search('migr')).hits.map((hit) => hit.pageId)).toEqual([drafts.id]);
  });

  it('Staging busca o texto atual e Produção o publicado', async () => {
    expect((await search('corporativo')).hits).toEqual([]);
    expect((await search('corporativo', 'production')).hits.map((hit) => hit.pageId)).toEqual([
      install.id,
    ]);
    // O rascunho não publicado não aparece na Produção.
    expect((await search('janeiro', 'production')).hits).toEqual([]);
  });

  it('exige 2 letras e não deixa quem não é membro buscar', async () => {
    expect((await search('a')).status).toBe(400);
    const stranger = await t.signUp('Estranho');
    expect((await search('instalacao', 'staging', stranger.cookie)).status).toBe(404);
  });

  it('página excluída sai da busca', async () => {
    const space = install.spaceId;
    const gone = (await (
      await post(`/spaces/${space}/pages`, { title: `Rascunho perdido ${suffix()}` })
    ).json()) as PageNode;
    expect((await search('perdido')).hits).toHaveLength(1);
    await t.request('DELETE', `${base}/pages/${gone.id}`, { cookie: owner.cookie });
    expect((await search('perdido')).hits).toEqual([]);
  });
});
