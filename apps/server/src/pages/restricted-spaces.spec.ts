import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type {
  AuditEvent,
  PageNode,
  SearchHit,
  Space,
  SpaceAccessSettings,
  WorkspaceIndex,
} from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAgent } from '../testing/agent.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const text = (value: string) => ({ type: 'text', text: value });

// Spaces restritos (ADR 0025): quem não está na lista não vê o space nem as páginas dele.
describe.skipIf(!hasDatabase)('spaces restritos (integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let admin: Person;
  let insider: Person;
  let outsider: Person;
  let workspaceId: string;
  let slug: string;
  let base: string;
  let open: Space;
  let secret: Space;
  let hiddenPage: PageNode;
  const clients: Client[] = [];

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });

  async function addMember(role: string) {
    const person = await t.signUp(role);
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: person.email, role, organizationId: workspaceId },
    });
    const { id } = await json<{ id: string }>(invite);
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: person.cookie,
      body: { invitationId: id },
    });
    return person;
  }

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    slug = `rs-${suffix()}`;
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Empresa', slug },
      }),
    );
    workspaceId = ws.id;
    base = `/api/workspaces/${workspaceId}`;
    admin = await addMember('admin');
    insider = await addMember('editor');
    outsider = await addMember('editor');

    open = await json<Space>(
      await as(owner, 'POST', '/spaces', { name: 'Geral', slug: `g-${suffix()}` }),
    );
    secret = await json<Space>(
      await as(owner, 'POST', '/spaces', { name: 'RH', slug: `rh-${suffix()}` }),
    );
    hiddenPage = await json<PageNode>(
      await as(owner, 'POST', `/spaces/${secret.id}/pages`, { title: 'Salários' }),
    );
    await as(owner, 'POST', `/pages/${hiddenPage.id}/revisions`, {
      content: { type: 'doc', content: [{ type: 'paragraph', content: [text('confidencial')] }] },
      baseRevisionId: null,
    });
    await as(owner, 'POST', `/spaces/${open.id}/pages`, { title: 'Boas-vindas' });

    const saved = await as(owner, 'PUT', `/spaces/${secret.id}/access`, {
      restricted: true,
      userIds: [insider.userId],
    });
    expect(saved.status).toBe(200);
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await t?.close();
  });

  it('só quem gerencia o workspace mexe no acesso, e só com membros', async () => {
    expect(
      (await as(insider, 'PUT', `/spaces/${secret.id}/access`, { restricted: false, userIds: [] }))
        .status,
    ).toBe(403);
    expect((await as(insider, 'GET', `/spaces/${secret.id}/access`)).status).toBe(403);
    const stranger = await t.signUp('Fora');
    const invalid = await as(owner, 'PUT', `/spaces/${secret.id}/access`, {
      restricted: true,
      userIds: [stranger.userId],
    });
    expect(invalid.status).toBe(400);
    const current = await json<SpaceAccessSettings>(
      await as(admin, 'GET', `/spaces/${secret.id}/access`),
    );
    expect(current).toEqual({ restricted: true, userIds: [insider.userId] });
  });

  it('quem está fora da lista não vê o space nem as páginas (404)', async () => {
    const spaces = await json<Space[]>(await as(outsider, 'GET', '/spaces'));
    expect(spaces.map((space) => space.id)).toEqual([open.id]);
    expect((await as(outsider, 'GET', `/spaces/${secret.id}`)).status).toBe(404);
    expect((await as(outsider, 'GET', `/spaces/${secret.id}/pages`)).status).toBe(404);
    expect((await as(outsider, 'POST', `/spaces/${secret.id}/pages`, { title: 'X' })).status).toBe(
      404,
    );
    expect((await as(outsider, 'GET', `/pages/${hiddenPage.id}`)).status).toBe(404);
    expect((await as(outsider, 'GET', `/pages/${hiddenPage.id}/staging`)).status).toBe(404);
    expect((await as(outsider, 'GET', `/pages/${hiddenPage.id}/revisions`)).status).toBe(404);
    expect((await as(outsider, 'POST', `/pages/${hiddenPage.id}/session`)).status).toBe(404);
    expect((await as(outsider, 'GET', `/activity?pageId=${hiddenPage.id}`)).status).toBe(404);

    const hits = await json<SearchHit[]>(await as(outsider, 'GET', '/search?q=confidencial'));
    expect(hits).toEqual([]);
    const index = await json<WorkspaceIndex>(await as(outsider, 'GET', '/index'));
    expect(index.spaces.map((space) => space.id)).toEqual([open.id]);
    expect(index.totals.pages).toBe(1);
    const events = await json<AuditEvent[]>(await as(outsider, 'GET', '/activity'));
    expect(events.some((event) => event.pageId === hiddenPage.id)).toBe(false);
    expect(events.some((event) => event.target.id === secret.id)).toBe(false);
  });

  it('quem está na lista e o admin veem tudo', async () => {
    for (const person of [insider, admin]) {
      const spaces = await json<Space[]>(await as(person, 'GET', '/spaces'));
      expect(spaces.find((space) => space.id === secret.id)?.restricted).toBe(true);
      expect((await as(person, 'GET', `/pages/${hiddenPage.id}`)).status).toBe(200);
      const hits = await json<SearchHit[]>(await as(person, 'GET', '/search?q=confidencial'));
      expect(hits.map((hit) => hit.pageId)).toEqual([hiddenPage.id]);
    }
  });

  it('o collab não deixa entrar na sessão de página escondida', async () => {
    const session = await json<{ id: string }>(
      await as(insider, 'POST', `/pages/${hiddenPage.id}/session`),
    );
    const accessFor = (person: Person) =>
      t.request('GET', `/api/collab/sessions/${session.id}/access`, { cookie: person.cookie });
    expect((await accessFor(insider)).status).toBe(200);
    expect((await accessFor(outsider)).status).toBe(404);
    expect((await as(outsider, 'GET', `/sessions/${session.id}/diff`)).status).toBe(404);
  });

  it('agente da pessoa de fora também não vê o space', async () => {
    const token = await connectAgent(t, outsider.cookie, 'wiki:read wiki:draft');
    const client = new Client({ name: 'teste', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${t.url}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    clients.push(client);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: { workspace: slug, ...args } });
      const output = (result.content as { text: string }[]).map((item) => item.text).join('\n');
      return { output, isError: Boolean(result.isError) };
    };

    const map = await call('get_workspace_map', {});
    expect(map.output).toContain('Geral');
    expect(map.output).not.toContain('Salários');
    expect((await call('read_page', { pageId: hiddenPage.id })).isError).toBe(true);
    expect((await call('search_pages', { query: 'confidencial' })).output).toBe('Nada encontrado.');
    expect(
      (await call('create_page', { spaceId: secret.id, title: 'X', markdown: 'x' })).isError,
    ).toBe(true);
  });

  it('abrir o space devolve o acesso a todos e registra na atividade', async () => {
    await as(owner, 'PUT', `/spaces/${secret.id}/access`, { restricted: false, userIds: [] });
    expect((await as(outsider, 'GET', `/pages/${hiddenPage.id}`)).status).toBe(200);
    const events = await json<AuditEvent[]>(await as(owner, 'GET', '/activity'));
    const changes = events.filter(
      (event) => event.action === 'space.updated' && event.target.id === secret.id,
    );
    expect(changes.map((event) => event.data['restricted'])).toEqual([false, true]);
  });
});
