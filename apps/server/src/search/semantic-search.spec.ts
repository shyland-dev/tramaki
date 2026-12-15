import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { and, eq, schema } from '@tramaki/db';
import type { PageNode, PromotionRequest, SearchHit } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHANGE_DELAY_MS } from '../events/workspace-events.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { createEmbedder } from './embedder.js';
import { SemanticIndex } from './semantic-index.service.js';

// Usa o modelo de verdade (ADR 0027): pnpm --filter @tramaki/server model:download. O CI baixa antes.
const embedder = createEmbedder(
  {
    SEMANTIC_SEARCH: true,
    SEMANTIC_MODEL_DIR: join(
      import.meta.dirname,
      '..',
      '..',
      'models',
      'paraphrase-multilingual-minilm',
    ),
  },
  () => undefined,
);

const suffix = () => randomBytes(4).toString('hex');
const doc = (...paragraphs: string[]) => ({
  type: 'doc',
  content: paragraphs.map((value) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: value }],
  })),
});
type Person = Awaited<ReturnType<TestApp['signUp']>>;

describe.skipIf(!hasDatabase || !embedder)('busca semântica (integração)', () => {
  let t: TestApp;
  let index: SemanticIndex;
  let owner: Person;
  let workspaceId: string;
  let base: string;
  let spaceId: string;
  let vacation: PageNode;
  let deploy: PageNode;
  let cake: PageNode;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });
  /** Espera o aviso da auditoria chegar ao índice e a fila esvaziar. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, CHANGE_DELAY_MS + 100));
    await index.idle();
  };
  const search = async (q: string, stage = 'staging', person = owner) => {
    const response = await as(
      person,
      'GET',
      `/search?${new URLSearchParams({ q, stage, mode: 'semantic' })}`,
    );
    return {
      status: response.status,
      hits: response.ok ? await json<SearchHit[]>(response) : [],
    };
  };
  const ids = (hits: SearchHit[]) => hits.map((hit) => hit.pageId);
  const createPage = async (title: string, ...paragraphs: string[]) => {
    const page = await json<PageNode>(
      await as(owner, 'POST', `/spaces/${spaceId}/pages`, { title }),
    );
    await as(owner, 'POST', `/pages/${page.id}/revisions`, {
      content: doc(...paragraphs),
      baseRevisionId: null,
    });
    return page;
  };

  beforeAll(async () => {
    t = await createTestApp({ embedder: embedder! });
    index = t.app.get(SemanticIndex);
    owner = await t.signUp('Dona');
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Semântica', slug: `sem-${suffix()}` },
      }),
    );
    workspaceId = ws.id;
    base = `/api/workspaces/${workspaceId}`;
    spaceId = (
      await json<{ id: string }>(
        await as(owner, 'POST', '/spaces', { name: 'Empresa', slug: `e-${suffix()}` }),
      )
    ).id;
    vacation = await createPage(
      'Como pedir férias',
      'Abra um chamado no RH com 30 dias de antecedência.',
      'O gestor aprova o período e o RH confirma por email.',
    );
    deploy = await createPage(
      'Deploy do servidor',
      'O deploy roda pelo GitHub Actions com um runner self-hosted.',
      'Cada merge na branch dev publica as imagens no registro.',
    );
    cake = await createPage(
      'Receita de bolo de cenoura',
      'Bata a cenoura com ovos e óleo, misture a farinha e asse por 40 minutos.',
    );
    await settle();
  }, 120_000);
  afterAll(() => t?.close());

  it('acha pelo significado, sem as mesmas palavras, em português e em inglês', async () => {
    const leave = await search('quero tirar uma folga do trabalho');
    expect(leave.status).toBe(200);
    expect(ids(leave.hits)[0]).toBe(vacation.id);
    expect(ids((await search('how do we release a new version of the server?')).hits)[0]).toBe(
      deploy.id,
    );
    expect(ids((await search('how do I request vacation?')).hits)[0]).toBe(vacation.id);
    const { hits } = await search('sobremesa para o café da tarde');
    expect(hits[0]).toMatchObject({ pageId: cake.id, title: 'Receita de bolo de cenoura' });
    expect(hits[0]!.snippet).toContain('cenoura');
  });

  it('cada página aparece uma vez e o índice só muda quando o conteúdo muda', async () => {
    const { hits } = await search('férias');
    expect(new Set(ids(hits)).size).toBe(hits.length);
    const before = await t.db
      .select({ id: schema.pageChunk.id })
      .from(schema.pageChunk)
      .where(eq(schema.pageChunk.pageId, vacation.id));
    await index.indexPage(workspaceId, vacation.id);
    const after = await t.db
      .select({ id: schema.pageChunk.id })
      .from(schema.pageChunk)
      .where(eq(schema.pageChunk.pageId, vacation.id));
    expect(after).toEqual(before);
  });

  it('Staging acompanha o texto atual e Produção só o publicado', async () => {
    expect(ids((await search('férias', 'production')).hits)).not.toContain(vacation.id);
    const promotion = await json<PromotionRequest>(
      await as(owner, 'POST', `/pages/${vacation.id}/promotions`),
    );
    await as(owner, 'POST', `/promotions/${promotion.id}/approve`);
    await settle();
    expect(ids((await search('pedido de férias', 'production')).hits)[0]).toBe(vacation.id);

    // O Staging muda de assunto: a Produção continua com o texto publicado.
    const [head] = await t.db
      .select({ id: schema.revision.id })
      .from(schema.revision)
      .where(eq(schema.revision.pageId, vacation.id));
    await as(owner, 'POST', `/pages/${vacation.id}/revisions`, {
      content: doc('Lista de compras: café, leite e pão.'),
      baseRevisionId: head!.id,
    });
    await settle();
    const [chunk] = await t.db
      .select({ text: schema.pageChunk.text })
      .from(schema.pageChunk)
      .where(and(eq(schema.pageChunk.pageId, vacation.id), eq(schema.pageChunk.stage, 'staging')));
    expect(chunk?.text).toContain('Lista de compras');
    expect(ids((await search('pedido de férias', 'production')).hits)[0]).toBe(vacation.id);
  });

  it('respeita os spaces restritos e tira as páginas excluídas', async () => {
    const outsider = await t.signUp('Fora');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: outsider.email, role: 'editor', organizationId: workspaceId },
    });
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: outsider.cookie,
      body: { invitationId: (await json<{ id: string }>(invite)).id },
    });
    expect(ids((await search('bolo', 'staging', outsider)).hits)).toContain(cake.id);
    await as(owner, 'PUT', `/spaces/${spaceId}/access`, { restricted: true, userIds: [] });
    expect((await search('bolo', 'staging', outsider)).hits).toEqual([]);
    await as(owner, 'PUT', `/spaces/${spaceId}/access`, { restricted: false, userIds: [] });

    await as(owner, 'DELETE', `/pages/${cake.id}`);
    expect(ids((await search('bolo de cenoura')).hits)).not.toContain(cake.id);
    await settle();
    const left = await t.db
      .select({ id: schema.pageChunk.id })
      .from(schema.pageChunk)
      .where(eq(schema.pageChunk.pageId, cake.id));
    expect(left).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('busca semântica desligada', () => {
  it('responde 404 e a config diz que está desligada', async () => {
    const t = await createTestApp();
    try {
      const owner = await t.signUp('Dona');
      const ws = (await (
        await t.request('POST', '/api/auth/organization/create', {
          cookie: owner.cookie,
          body: { name: 'Sem modelo', slug: `nosem-${suffix()}` },
        })
      ).json()) as { id: string };
      const response = await t.request(
        'GET',
        `/api/workspaces/${ws.id}/search?${new URLSearchParams({ q: 'férias', mode: 'semantic' })}`,
        { cookie: owner.cookie },
      );
      expect(response.status).toBe(404);
      const config = (await (await t.request('GET', '/api/auth-config')).json()) as {
        semanticSearch: boolean;
      };
      expect(config.semanticSearch).toBe(false);
    } finally {
      await t.close();
    }
  });
});
