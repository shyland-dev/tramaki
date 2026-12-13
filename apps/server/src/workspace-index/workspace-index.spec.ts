import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type { PageNode, PromotionRequest, WorkspaceIndex } from '@tramaki/shared';
import { toMarkdown } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestApp,
  hasDatabase,
  TEST_COLLAB_SECRET,
  type TestApp,
} from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const text = (value: string) => ({ type: 'text', text: value });
const link = (pageId: string) => ({ type: 'pageLink', attrs: { pageId, label: 'x' } });

describe.skipIf(!hasDatabase)('índice global do workspace (integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let base: string;
  const json = async <T>(response: Response) => (await response.json()) as T;
  const post = (path: string, body: unknown = {}) =>
    t.request('POST', `${base}${path}`, { cookie: owner.cookie, body });

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Docs', slug: `ws-${suffix()}` },
      }),
    );
    base = `/api/workspaces/${ws.id}`;
  });
  afterAll(() => t?.close());

  it('monta a árvore com resumo, assuntos, ligações (inclusive do rascunho) e publicação', async () => {
    const space = await json<{ id: string }>(
      await post('/spaces', { name: 'Guia', slug: `s-${suffix()}`, description: 'Como usar' }),
    );
    const install = await json<PageNode>(
      await post(`/spaces/${space.id}/pages`, { title: 'Instalação' }),
    );
    const windows = await json<PageNode>(
      await post(`/spaces/${space.id}/pages`, { title: 'Windows', parentId: install.id }),
    );
    const reqs = await json<PageNode>(
      await post(`/spaces/${space.id}/pages`, { title: 'Requisitos' }),
    );

    await post(`/pages/${install.id}/revisions`, {
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [text('Passos')] },
          { type: 'paragraph', content: [text('Antes, veja '), link(reqs.id)] },
        ],
      },
      baseRevisionId: null,
    });
    const promotion = await json<PromotionRequest>(await post(`/pages/${install.id}/promotions`));
    await post(`/promotions/${promotion.id}/approve`);

    // Requisitos só tem rascunho (sessão ao vivo) citando a Instalação.
    const session = await json<{ id: string }>(await post(`/pages/${reqs.id}/session`));
    const draft = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [text('Precisa de '), link(install.id)] }],
    };
    await t.db
      .update(schema.collabSession)
      .set({ contentJson: draft, contentMd: toMarkdown(draft), updatedAt: new Date() })
      .where(eq(schema.collabSession.id, session.id));
    await fetch(`${t.url}/api/internal/collab/sessions/${session.id}/close`, {
      method: 'POST',
      headers: { 'x-tramaki-collab-secret': TEST_COLLAB_SECRET },
    });
    // O link do rascunho já vale para "Mencionada em".
    const backlinks = await json<PageNode[]>(
      await t.request('GET', `${base}/pages/${install.id}/backlinks`, { cookie: owner.cookie }),
    );
    expect(backlinks.map((p) => p.id)).toEqual([reqs.id]);

    const index = await json<WorkspaceIndex>(
      await t.request('GET', `${base}/index`, { cookie: owner.cookie }),
    );
    expect(index.totals).toEqual({ spaces: 1, pages: 3, links: 2, published: 1 });
    const pages = index.spaces[0]!.pages;
    const byId = new Map(pages.map((p) => [p.id, p]));
    // Pai antes do filho.
    expect(pages.findIndex((p) => p.id === install.id)).toBeLessThan(
      pages.findIndex((p) => p.id === windows.id),
    );
    expect(byId.get(install.id)).toMatchObject({
      path: 'Guia / Instalação',
      summary: 'Antes, veja Requisitos',
      headings: [{ level: 2, text: 'Passos' }],
      linksTo: [reqs.id],
      linkedFrom: [reqs.id],
      production: { revisionNumber: 1 },
    });
    expect(byId.get(windows.id)).toMatchObject({
      path: 'Guia / Instalação / Windows',
      summary: '',
      production: null,
      updatedAt: null,
    });
    expect(byId.get(reqs.id)).toMatchObject({
      summary: 'Precisa de Instalação',
      linksTo: [install.id],
    });

    const markdown = await t.request('GET', `${base}/index.md`, { cookie: owner.cookie });
    expect(markdown.headers.get('content-type')).toContain('text/markdown');
    const md = await markdown.text();
    expect(md).toContain('# Índice do workspace Docs');
    expect(md).toContain('## Guia');
    expect(md).toContain(`- [Instalação](/w/`);
    expect(md).toContain('  - [Windows]');
    expect(md).toContain('Cita: [[Requisitos]]');
    expect(md).toContain('Produção: revisão #1');
  });

  it('quem não é membro não vê o índice', async () => {
    const stranger = await t.signUp('Fora');
    const response = await t.request('GET', `${base}/index.md`, { cookie: stranger.cookie });
    expect(response.status).toBe(404);
  });
});
