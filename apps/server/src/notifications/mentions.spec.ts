import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { eq, schema } from '@tramaki/db';
import type { NotificationList, PageNode, Revision, Space, SpacePerson } from '@tramaki/shared';
import { toMarkdown } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAgent } from '../testing/agent.js';
import {
  createTestApp,
  hasDatabase,
  TEST_COLLAB_SECRET,
  type TestApp,
} from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
type Inline = { type: string; text?: string; attrs?: Record<string, unknown> };
const text = (value: string): Inline => ({ type: 'text', text: value });
const doc = (...content: Inline[]) => ({ type: 'doc', content: [{ type: 'paragraph', content }] });

describe.skipIf(!hasDatabase)('menções nas páginas (ADR 0028, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>> & { name: string };
  let ana: Person;
  let bia: Person;
  let caio: Person;
  let workspaceId: string;
  let slug: string;
  let base: string;
  let space: Space;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });
  const mention = (person: Person, label = person.name): Inline => ({
    type: 'mention',
    attrs: { userId: person.userId, label },
  });

  async function member(name: string): Promise<Person> {
    const person = { ...(await t.signUp(name)), name };
    const { id } = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: ana.cookie,
        body: { email: person.email, role: 'editor', organizationId: workspaceId },
      }),
    );
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: person.cookie,
      body: { invitationId: id },
    });
    return person;
  }

  const newPage = async (spaceId = space.id) =>
    (
      await json<PageNode>(
        await as(ana, 'POST', `/spaces/${spaceId}/pages`, { title: `Guia ${suffix()}` }),
      )
    ).id;

  async function save(person: Person, pageId: string, base: string | null, ...content: Inline[]) {
    const response = await as(person, 'POST', `/pages/${pageId}/revisions`, {
      content: doc(...content),
      baseRevisionId: base,
    });
    expect(response.status).toBe(201);
    return json<Revision>(response);
  }

  /** Quem mencionou a pessoa na página (um aviso por página, ou nenhum). */
  async function mentionsOf(person: Person, pageId: string): Promise<string[]> {
    const { items } = await json<NotificationList>(
      await t.request('GET', '/api/me/notifications', { cookie: person.cookie }),
    );
    return items.flatMap((item) =>
      item.type === 'page.mention' && item.data.pageId === pageId ? [item.data.actorName] : [],
    );
  }

  const taskNotices = async (person: Person, pageId: string) =>
    (
      await json<NotificationList>(
        await t.request('GET', '/api/me/notifications', { cookie: person.cookie }),
      )
    ).items.filter((item) => item.type === 'task.assigned' && item.data.pageId === pageId).length;

  beforeAll(async () => {
    t = await createTestApp();
    ana = { ...(await t.signUp('Ana')), name: 'Ana' };
    slug = `mn-${suffix()}`;
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Docs', slug },
        }),
      )
    ).id;
    base = `/api/workspaces/${workspaceId}`;
    bia = await member('Bia Reis');
    caio = await member('Caio');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(() => t?.close());

  it('avisa a pessoa uma vez por página, e nunca quem se mencionou', async () => {
    const pageId = await newPage();
    const first = await save(ana, pageId, null, mention(bia), mention(ana));
    expect(await mentionsOf(bia, pageId)).toEqual(['Ana']);
    expect(await mentionsOf(ana, pageId)).toEqual([]);

    const second = await save(caio, pageId, first.id, text('Oi '), mention(bia), mention(ana));
    // A menção à Ana já estava lá: a edição do Caio não avisa ninguém.
    expect(await mentionsOf(ana, pageId)).toEqual([]);
    const third = await save(caio, pageId, second.id, text('Sem menções'));
    await save(caio, pageId, third.id, mention(bia));
    expect(await mentionsOf(bia, pageId)).toEqual(['Ana']);
  });

  it('tarefa nova avisa o responsável, mesmo já citado; marcar como feita não avisa', async () => {
    const pageId = await newPage();
    const write = async (base: string | null, done: boolean, ...people: Person[]) => {
      const response = await as(ana, 'POST', `/pages/${pageId}/revisions`, {
        content: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [mention(bia)] },
            {
              type: 'taskList',
              content: people.map((person) => ({
                type: 'taskItem',
                attrs: { checked: done },
                content: [{ type: 'paragraph', content: [text('Revisar '), mention(person)] }],
              })),
            },
          ],
        },
        baseRevisionId: base,
      });
      expect(response.status).toBe(201);
      return json<Revision>(response);
    };
    const first = await save(ana, pageId, null, mention(bia));
    const second = await write(first.id, false, bia);
    expect(await taskNotices(bia, pageId)).toBe(1);
    const third = await write(second.id, true, bia);
    expect(await taskNotices(bia, pageId)).toBe(1);
    await write(third.id, true, bia, bia, caio, ana);
    expect(await taskNotices(bia, pageId)).toBe(2);
    expect(await taskNotices(caio, pageId)).toBe(1);
    // Um aviso só por tarefa: sem repetir o da menção, e nada para quem escreveu.
    expect(await mentionsOf(caio, pageId)).toEqual([]);
    expect(await taskNotices(ana, pageId)).toBe(0);
  });

  it('o nome guardado é o atual, não o que o cliente mandou', async () => {
    const saved = await save(ana, await newPage(), null, mention(bia, 'Nome falso'));
    expect(saved.contentMd).toBe('@[Bia Reis]\n');
  });

  it('a sessão ao vivo avisa ao fechar, com quem editou', async () => {
    const pageId = await newPage();
    const session = await json<{ id: string }>(await as(ana, 'POST', `/pages/${pageId}/session`));
    const content = doc(mention(bia), mention(caio));
    await t.db
      .update(schema.collabSession)
      .set({
        contentJson: content,
        contentMd: toMarkdown(content),
        editorIds: [ana.userId, bia.userId],
      })
      .where(eq(schema.collabSession.id, session.id));
    expect(await mentionsOf(caio, pageId)).toEqual([]);
    await fetch(`${t.url}/api/internal/collab/sessions/${session.id}/close`, {
      method: 'POST',
      headers: { 'x-tramaki-collab-secret': TEST_COLLAB_SECRET },
    });
    expect(await mentionsOf(caio, pageId)).toEqual(['Ana, Bia Reis']);
    expect(await mentionsOf(bia, pageId)).toEqual(['Ana']);
  });

  it('space restrito: quem não vê não é sugerido nem avisado', async () => {
    const secret = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'RH' }));
    await as(ana, 'PUT', `/spaces/${secret.id}/access`, { restricted: true, userIds: [] });
    const people = await json<SpacePerson[]>(await as(ana, 'GET', `/spaces/${secret.id}/people`));
    expect(people).toEqual([{ id: ana.userId, name: 'Ana' }]);
    expect((await as(bia, 'GET', `/spaces/${secret.id}/people`)).status).toBe(404);
    const open = await json<SpacePerson[]>(await as(bia, 'GET', `/spaces/${space.id}/people`));
    expect(open.map((person) => person.name)).toEqual(['Ana', 'Bia Reis', 'Caio']);

    const pageId = await newPage(secret.id);
    await save(ana, pageId, null, mention(bia));
    expect(await mentionsOf(bia, pageId)).toEqual([]);
  });

  it('grupo avisa quem está nele e vê o space, menos quem escreveu', async () => {
    const group = (id: string, label: string): Inline => ({
      type: 'mention',
      attrs: { userId: `group:${id}`, label },
    });
    const pageId = await newPage();
    const saved = await save(bia, pageId, null, group('admins', 'nome falso'));
    expect(saved.contentMd).toBe('@[admins]\n');
    expect(await mentionsOf(ana, pageId)).toEqual(['Bia Reis']);
    expect(await mentionsOf(caio, pageId)).toEqual([]);

    const everyone = await newPage();
    await save(ana, everyone, null, group('all', 'everyone'));
    expect(await mentionsOf(bia, everyone)).toEqual(['Ana']);
    expect(await mentionsOf(caio, everyone)).toEqual(['Ana']);
    expect(await mentionsOf(ana, everyone)).toEqual([]);

    const secret = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Diretoria' }));
    await as(ana, 'PUT', `/spaces/${secret.id}/access`, { restricted: true, userIds: [] });
    const hidden = await newPage(secret.id);
    await save(ana, hidden, null, group('all', 'todos'));
    expect(await mentionsOf(bia, hidden)).toEqual([]);
  });

  it('comentário da publicação avisa os citados, sem repetir quem já recebeu o pedido', async () => {
    const pageId = await newPage();
    await save(bia, pageId, null, text('Conteúdo'));
    const types = async (person: Person) => {
      const { items } = await json<NotificationList>(
        await t.request('GET', '/api/me/notifications', { cookie: person.cookie }),
      );
      return items
        .filter((item) => 'pageId' in item.data && item.data.pageId === pageId)
        .map((item) => item.type)
        .sort();
    };
    const request = await json<{ id: string; spaceId: string }>(
      await as(bia, 'POST', `/pages/${pageId}/promotions`, {
        message: 'Confere, @[Caio] e @[revisores]?',
      }),
    );
    expect(request.spaceId).toBe(space.id);
    expect(await types(caio)).toEqual(['promotion.mention']);
    // A dona revisa: já recebeu o próprio pedido.
    expect(await types(ana)).toEqual(['promotion.requested']);

    await as(ana, 'POST', `/promotions/${request.id}/reject`, {
      comment: 'Falta o passo 2, @[Bia Reis]. @[Caio], ajuda?',
    });
    expect(await types(bia)).toEqual(['promotion.rejected']);
    expect(await types(caio)).toEqual(['promotion.mention', 'promotion.mention']);
  });

  it('agente de IA menciona com @[Nome]; nome repetido fica como texto', async () => {
    const twins = [await member('Duda'), await member('Duda')];
    const token = await connectAgent(t, ana.cookie, 'wiki:read wiki:draft');
    const client = new Client({ name: 'teste', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${t.url}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    try {
      const result = await client.callTool({
        name: 'create_page',
        arguments: {
          workspace: slug,
          spaceId: space.id,
          title: 'Do agente',
          markdown: 'Veja, @[bia reis] e @[Duda].',
        },
      });
      const output = (result.content as { text: string }[])[0]!.text;
      const pageId = /id: ([\w-]+)/.exec(output)![1]!;
      expect((await mentionsOf(bia, pageId))[0]).toContain('(por Ana)');
      for (const twin of twins) expect(await mentionsOf(twin, pageId)).toEqual([]);
    } finally {
      await client.close();
    }
  });
});
