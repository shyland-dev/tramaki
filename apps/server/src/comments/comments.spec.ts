import { randomBytes } from 'node:crypto';
import type { AuditEvent, CommentThread, NotificationList, PageNode, Space } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('comentários (ADR 0036, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>> & { name: string };
  let ana: Person;
  let bia: Person;
  let leitor: Person;
  let base: string;
  let workspaceId: string;
  let space: Space;
  let pageId: string;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });
  const comments = (page = pageId) => `/pages/${page}/comments`;

  async function member(name: string, role: string): Promise<Person> {
    const person = { ...(await t.signUp(name)), name };
    const { id } = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: ana.cookie,
        body: { email: person.email, role, organizationId: workspaceId },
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
  const add = async (person: Person, body: string, page = pageId, anchor: unknown = null) =>
    json<CommentThread>(await as(person, 'POST', comments(page), { body, anchor }));
  const notices = async (person: Person, threadId: string) => {
    const response = await t.request('GET', '/api/me/notifications', { cookie: person.cookie });
    return (await json<NotificationList>(response)).items
      .filter((item) => 'threadId' in item.data && item.data.threadId === threadId)
      .map((item) => item.type);
  };

  beforeAll(async () => {
    t = await createTestApp();
    ana = { ...(await t.signUp('Ana')), name: 'Ana' };
    const created = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: ana.cookie,
        body: { name: 'Comentários', slug: `comentarios-${suffix()}` },
      }),
    );
    workspaceId = created.id;
    base = `/api/workspaces/${workspaceId}`;
    bia = await member('Bia', 'editor');
    leitor = await member('Leo', 'viewer');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guias' }));
    pageId = await newPage();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('comenta num trecho, responde, resolve e reabre ao responder', async () => {
    const anchor = { quote: 'deploy', prefix: 'antes do ', suffix: ', teste', start: 9 };
    const thread = await add(leitor, '  Qual ambiente?  ', pageId, anchor);
    expect(thread).toMatchObject({
      anchor,
      resolved: null,
      comments: [{ author: { id: leitor.userId, name: 'Leo' }, body: 'Qual ambiente?' }],
    });
    const path = `${comments()}/${thread.id}`;
    const resolved = await as(bia, 'PUT', `${path}/resolved`, { resolved: true });
    expect(await json<CommentThread>(resolved)).toMatchObject({ resolved: { by: 'Bia' } });
    const replied = await as(ana, 'POST', `${path}/replies`, { body: 'Staging' });
    expect(replied.status).toBe(201);
    const list = await json<CommentThread[]>(await as(bia, 'GET', comments()));
    const found = list.find(({ id }) => id === thread.id)!;
    expect(found.resolved).toBeNull();
    expect(found.comments.map((item) => item.body)).toEqual(['Qual ambiente?', 'Staging']);
    const events = await json<AuditEvent[]>(await as(ana, 'GET', `/activity?pageId=${pageId}`));
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining(['comment.created', 'comment.replied', 'comment.resolved']),
    );
    expect(JSON.stringify(events)).not.toContain('Qual ambiente?');
  });

  it('avisa os citados e quem está na conversa, uma vez e nunca quem escreveu', async () => {
    const thread = await add(ana, 'Veja isto, @[Bia] e @[Ana]');
    expect(await notices(bia, thread.id)).toEqual(['comment.mention']);
    expect(await notices(ana, thread.id)).toEqual([]);
    expect(await notices(leitor, thread.id)).toEqual([]);
    await as(bia, 'POST', `${comments()}/${thread.id}/replies`, { body: 'Vi' });
    expect(await notices(ana, thread.id)).toEqual(['comment.reply']);
    await as(ana, 'POST', `${comments()}/${thread.id}/replies`, { body: 'Valeu, @[Bia]' });
    expect(await notices(bia, thread.id)).toEqual(['comment.mention', 'comment.mention']);
  });

  it('só quem escreveu ou admin exclui; a conversa vazia some', async () => {
    const thread = await add(leitor, 'Apague isto');
    const reply = await json<CommentThread>(
      await as(bia, 'POST', `${comments()}/${thread.id}/replies`, { body: 'Também' }),
    );
    const [first, second] = reply.comments;
    const remove = (person: Person, id: string) =>
      as(person, 'DELETE', `${comments()}/messages/${id}`);
    expect((await remove(bia, first!.id)).status).toBe(403);
    expect((await remove(leitor, first!.id)).status).toBe(204);
    expect((await remove(ana, second!.id)).status).toBe(204);
    expect((await remove(ana, second!.id)).status).toBe(404);
    const list = await json<CommentThread[]>(await as(ana, 'GET', comments()));
    expect(list.some(({ id }) => id === thread.id)).toBe(false);
  });

  it('valida o corpo e não mistura páginas', async () => {
    expect((await as(ana, 'POST', comments(), { body: ' ' })).status).toBe(400);
    const thread = await add(ana, 'Da primeira página');
    const other = await newPage();
    const reply = await as(ana, 'POST', `${comments(other)}/${thread.id}/replies`, { body: 'x' });
    expect(reply.status).toBe(404);
    await as(ana, 'DELETE', `/pages/${other}`);
    expect((await as(ana, 'POST', comments(other), { body: 'x' })).status).toBe(404);
  });

  it('space restrito, quem só vê o Publicado e quem é de fora não chegam aos comentários', async () => {
    const closed = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Diretoria' }));
    await as(ana, 'PUT', `/spaces/${closed.id}/access`, { restricted: true, userIds: [] });
    const secret = await newPage(closed.id);
    const thread = await add(ana, 'Só a diretoria, @[Bia]', secret);
    expect(await notices(bia, thread.id)).toEqual([]);
    expect((await as(bia, 'GET', comments(secret))).status).toBe(404);
    const outsider = { ...(await t.signUp('Fora')), name: 'Fora' };
    expect((await as(outsider, 'GET', comments())).status).toBe(404);
    const rule = { role: 'viewer', permission: 'staging:read' };
    await as(ana, 'PUT', '/roles', { ...rule, allowed: false });
    expect((await as(leitor, 'GET', comments())).status).toBe(403);
    expect((await as(leitor, 'POST', comments(), { body: 'x' })).status).toBe(403);
    await as(ana, 'PUT', '/roles', { ...rule, allowed: true });
  });
});
