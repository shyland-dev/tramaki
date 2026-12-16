import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { and, desc, eq, schema } from '@tramaki/db';
import type { PageNode, PromotionRequest, WorkspaceIndex } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RevisionsService } from '../revisions/revisions.service.js';
import { EMPTY_VERSION } from './mcp-tools.js';
import { connectAgent, registerAgentClient } from '../testing/agent.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const text = (value: string) => ({ type: 'text', text: value });

describe.skipIf(!hasDatabase)('MCP (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let slug: string;
  let workspaceId: string;
  let spaceId: string;
  let guide: PageNode;
  const clients: Client[] = [];

  const post = (path: string, body: unknown = {}) =>
    t.request('POST', `/api/workspaces/${workspaceId}${path}`, { cookie: owner.cookie, body });

  async function agent(scope: string, clientId?: string): Promise<Client> {
    const token = await connectAgent(t, owner.cookie, scope, clientId);
    const client = new Client({ name: 'teste', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${t.url}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    clients.push(client);
    return client;
  }

  async function call(client: Client, name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const output = (result.content as { text: string }[]).map((item) => item.text).join('\n');
    return { output, isError: Boolean(result.isError) };
  }

  /** Lê o Staging e devolve o `version` que a edição exige. */
  async function versionOf(client: Client, pageId: string): Promise<string> {
    const { output } = await call(client, 'read_page', { workspace: slug, pageId });
    return /version: (\S+)/.exec(output)![1]!;
  }

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    slug = `mcp-${suffix()}`;
    const ws = (await (
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Docs MCP', slug },
      })
    ).json()) as { id: string };
    workspaceId = ws.id;
    spaceId = (
      (await (await post('/spaces', { name: 'Guia', slug: `s-${suffix()}` })).json()) as {
        id: string;
      }
    ).id;
    guide = (await (await post(`/spaces/${spaceId}/pages`, { title: 'Guia' })).json()) as PageNode;
    await post(`/pages/${guide.id}/revisions`, {
      content: { type: 'doc', content: [{ type: 'paragraph', content: [text('Versão oficial')] }] },
      baseRevisionId: null,
    });
    const promotion = (await (
      await post(`/pages/${guide.id}/promotions`)
    ).json()) as PromotionRequest;
    await post(`/promotions/${promotion.id}/approve`);
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await t?.close();
  });

  it('sem token responde 401 com o caminho da descoberta do OAuth', async () => {
    const response = await fetch(`${t.url}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      'resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it('recusa browser de outra origem', async () => {
    const response = await fetch(`${t.url}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: '{}',
    });
    expect(response.status).toBe(403);
  });

  it('só leitura: lista workspaces, lê o mapa e as duas camadas, sem tools de escrita', async () => {
    const client = await agent('wiki:read');
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(tools).toEqual([
      'get_workspace_map',
      'list_revisions',
      'list_workspaces',
      'read_page',
      'search_pages',
    ]);
    expect(
      (await call(client, 'search_pages', { workspace: slug, query: 'versao oficial' })).output,
    ).toContain(`- Guia (id: ${guide.id})`);
    expect(
      (await call(client, 'list_revisions', { workspace: slug, pageId: guide.id })).output,
    ).toContain('revisão 1 · manual · Dona');

    expect((await call(client, 'list_workspaces', {})).output).toContain(`slug: ${slug}`);
    const map = (await call(client, 'get_workspace_map', { workspace: slug })).output;
    expect(map).toContain(guide.id);
    // O create_page exige o spaceId: o mapa mostra o id de cada space.
    expect(map).toContain(`## Guia (space:${spaceId})`);
    const production = await call(client, 'read_page', {
      workspace: slug,
      pageId: guide.id,
      stage: 'production',
    });
    expect(production.output).toContain('Versão oficial');
    expect(production.output).toContain('aprovada por Dona');

    const other = await call(client, 'list_workspaces', {});
    expect(other.isError).toBe(false);
    const missing = await call(client, 'get_workspace_map', { workspace: 'nao-existe' });
    expect(missing).toEqual({ output: 'Workspace não encontrado', isError: true });
  });

  it('edita o Staging com o version lido, como agente, sem tocar a Produção', async () => {
    const clientId = await registerAgentClient(t, 'Claude Code');
    const client = await agent('wiki:read wiki:draft promotion:request', clientId);

    const stale = await call(client, 'update_page', {
      workspace: slug,
      pageId: guide.id,
      version: 'velha',
      markdown: 'x',
    });
    expect(stale.isError).toBe(true);
    expect(stale.output).toContain('mudou desde a sua leitura');
    expect(stale.output).toContain(`version atual: ${await versionOf(client, guide.id)}`);

    const updated = await call(client, 'update_page', {
      workspace: slug,
      pageId: guide.id,
      version: await versionOf(client, guide.id),
      markdown: '# Guia\n\nTexto do **agente**.',
    });
    expect(updated.isError).toBe(false);

    const [head] = await t.db
      .select()
      .from(schema.revision)
      .where(eq(schema.revision.pageId, guide.id))
      .orderBy(desc(schema.revision.number))
      .limit(1);
    expect(head).toMatchObject({ origin: 'mcp', createdBy: owner.userId });
    expect(head!.contentMd).toBe('# Guia\n\nTexto do **agente**.\n');
    const [event] = await t.db
      .select()
      .from(schema.auditEvent)
      .where(
        and(
          eq(schema.auditEvent.pageId, guide.id),
          eq(schema.auditEvent.action, 'revision.created'),
        ),
      )
      .orderBy(desc(schema.auditEvent.createdAt))
      .limit(1);
    expect(event).toMatchObject({ actorType: 'agent', actorName: 'Claude Code (por Dona)' });

    // A Produção continua a versão aprovada.
    const production = await call(client, 'read_page', {
      workspace: slug,
      pageId: guide.id,
      stage: 'production',
    });
    expect(production.output).toContain('Versão oficial');

    // Pedir publicação abre o pedido como agente; aprovar continua sendo de uma pessoa.
    const requested = await call(client, 'request_publication', {
      workspace: slug,
      pageId: guide.id,
      message: 'Texto revisado',
    });
    expect(requested.isError).toBe(false);
    const [request] = await t.db
      .select()
      .from(schema.promotionRequest)
      .where(
        and(
          eq(schema.promotionRequest.pageId, guide.id),
          eq(schema.promotionRequest.status, 'open'),
        ),
      );
    expect(request).toMatchObject({
      requestedByType: 'agent',
      requestedByName: 'Claude Code (por Dona)',
    });
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain('approve');
  });

  it('cria página com [[Título]] ligado à página existente', async () => {
    const client = await agent('wiki:read wiki:draft');
    const created = await call(client, 'create_page', {
      workspace: slug,
      spaceId,
      title: 'Instalação',
      markdown: 'Antes, leia o [[Guia]].',
    });
    expect(created.isError).toBe(false);
    const pageId = /id: ([\w-]+)/.exec(created.output)![1]!;
    const [link] = await t.db
      .select()
      .from(schema.pageLink)
      .where(eq(schema.pageLink.sourcePageId, pageId));
    expect(link?.targetPageId).toBe(guide.id);
  });

  it('[[Título]] salvo antes de a página existir passa a ligar quando ela é criada', async () => {
    const client = await agent('wiki:read wiki:draft');
    const title = `Folha_${suffix()}`;
    const created = await call(client, 'create_page', {
      workspace: slug,
      spaceId,
      title: `Raiz ${suffix()}`,
      markdown: `Comece pela [[${title.toUpperCase()}]].`,
    });
    const rootId = /id: ([\w-]+)/.exec(created.output)![1]!;
    const version = await versionOf(client, rootId);

    const leaf = (await (await post(`/spaces/${spaceId}/pages`, { title })).json()) as PageNode;

    const get = async (path: string) =>
      (
        await t.request('GET', `/api/workspaces/${workspaceId}${path}`, { cookie: owner.cookie })
      ).json();
    const backlinks = (await get(`/pages/${leaf.id}/backlinks`)) as PageNode[];
    expect(backlinks.map((page) => page.id)).toEqual([rootId]);
    const index = (await get('/index')) as WorkspaceIndex;
    const pages = new Map(index.spaces.flatMap((s) => s.pages).map((page) => [page.id, page]));
    expect(pages.get(rootId)).toMatchObject({
      linksTo: [leaf.id],
      summary: `Comece pela ${title}.`,
    });
    expect(pages.get(leaf.id)?.linkedFrom).toEqual([rootId]);
    // Nada foi gravado na página que cita: o version lido antes continua valendo.
    expect(await versionOf(client, rootId)).toBe(version);
  });

  describe('página vazia (sem revisão nem rascunho)', () => {
    const emptyPage = async () =>
      (await (
        await post(`/spaces/${spaceId}/pages`, { title: `Vazia ${suffix()}` })
      ).json()) as PageNode;
    const revisions = (pageId: string) =>
      t.db.select().from(schema.revision).where(eq(schema.revision.pageId, pageId));
    const personWrites = (pageId: string) =>
      post(`/pages/${pageId}/revisions`, {
        content: { type: 'doc', content: [{ type: 'paragraph', content: [text('Da pessoa')] }] },
        baseRevisionId: null,
      });

    it('o version lido aceita a escrita e cria a primeira revisão mcp', async () => {
      const page = await emptyPage();
      const client = await agent('wiki:read wiki:draft');
      expect(await versionOf(client, page.id)).toBe(EMPTY_VERSION);

      const updated = await call(client, 'update_page', {
        workspace: slug,
        pageId: page.id,
        version: EMPTY_VERSION,
        markdown: 'Primeiro texto.',
      });
      expect(updated).toMatchObject({ isError: false });
      expect(updated.output).toContain('revisão 1');
      const rows = await revisions(page.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ number: 1, origin: 'mcp', contentMd: 'Primeiro texto.\n' });
    });

    it('se outra escrita criou a revisão depois da leitura, dá conflito com a version atual', async () => {
      const page = await emptyPage();
      const client = await agent('wiki:read wiki:draft');
      const version = await versionOf(client, page.id);
      await personWrites(page.id);
      const [created] = await revisions(page.id);

      const refused = await call(client, 'update_page', {
        workspace: slug,
        pageId: page.id,
        version,
        markdown: 'x',
      });
      expect(refused.isError).toBe(true);
      expect(refused.output).toContain(
        `version enviada: ${EMPTY_VERSION}; version atual: ${created!.id}`,
      );
      expect(await revisions(page.id)).toHaveLength(1);
    });

    it('a trava na gravação pega a escrita que entra entre a checagem e o insert', async () => {
      const page = await emptyPage();
      const client = await agent('wiki:read wiki:draft');
      const service = t.app.get(RevisionsService);
      const original = service.create.bind(service);
      // Simula a corrida: a pessoa salva logo antes da gravação do agente.
      const spy = vi.spyOn(service, 'create').mockImplementationOnce(async (input) => {
        await personWrites(page.id);
        return original(input);
      });
      try {
        const refused = await call(client, 'update_page', {
          workspace: slug,
          pageId: page.id,
          version: EMPTY_VERSION,
          markdown: 'x',
        });
        const [created] = await revisions(page.id);
        expect(refused.isError).toBe(true);
        expect(refused.output).toContain(`version atual: ${created!.id}`);
        expect(await revisions(page.id)).toHaveLength(1);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('com sessão ao vivo aberta, o agente só lê', async () => {
    const page = (await (
      await post(`/spaces/${spaceId}/pages`, { title: `Ao vivo ${suffix()}` })
    ).json()) as PageNode;
    await post(`/pages/${page.id}/session`);
    const client = await agent('wiki:read wiki:draft');
    const read = await call(client, 'read_page', { workspace: slug, pageId: page.id });
    expect(read.output).toContain('sessão ao vivo aberta');
    const refused = await call(client, 'update_page', {
      workspace: slug,
      pageId: page.id,
      version: await versionOf(client, page.id),
      markdown: 'x',
    });
    expect(refused).toMatchObject({ isError: true });
    expect(refused.output).toContain('sessão ao vivo');
  });
});
