import { randomBytes } from 'node:crypto';
import type {
  NotificationList,
  PageMarks,
  PageNode,
  PromotionRequest,
  Shortcuts,
  Space,
} from '@tramaki/shared';
import { schema } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('favoritas, recentes e seguidas (ADR 0040, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let ana: Person;
  let bia: Person;
  let leo: Person;
  let workspaceId: string;
  let space: Space;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `/api/workspaces/${workspaceId}${path}`, { cookie: person.cookie, body });

  async function member(name: string, role: string): Promise<Person> {
    const person = await t.signUp(name);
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

  const newPage = async (title: string, spaceId = space.id) => {
    const page = await json<PageNode>(
      await as(ana, 'POST', `/spaces/${spaceId}/pages`, { title: `${title} ${suffix()}` }),
    );
    await write(page.id, null);
    return page;
  };
  const write = async (pageId: string, baseRevisionId: string | null) =>
    json<{ id: string }>(
      await as(ana, 'POST', `/pages/${pageId}/revisions`, {
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: suffix() }] }],
        },
        baseRevisionId,
      }),
    );
  /** Pedido de `author`, aprovado pela Ana. */
  async function publish(author: Person, pageId: string): Promise<void> {
    const request = await json<PromotionRequest>(
      await as(author, 'POST', `/pages/${pageId}/promotions`, {}),
    );
    expect((await as(ana, 'POST', `/promotions/${request.id}/approve`, {})).status).toBe(200);
  }
  const shortcuts = async (person: Person) => {
    const { favorites, recent } = await json<Shortcuts>(await as(person, 'GET', '/shortcuts'));
    return { favorites: favorites.map(({ id }) => id), recent: recent.map(({ id }) => id) };
  };
  const notices = async (person: Person, pageId: string) =>
    (
      await json<NotificationList>(
        await t.request('GET', '/api/me/notifications', { cookie: person.cookie }),
      )
    ).items.filter((item) => item.type === 'page.published' && item.data.pageId === pageId).length;

  beforeAll(async () => {
    t = await createTestApp();
    ana = await t.signUp('Ana');
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Atalhos', slug: `atalhos-${suffix()}` },
        }),
      )
    ).id;
    bia = await member('Bia', 'editor');
    leo = await member('Leo', 'viewer');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(() => t?.close());

  it('cada pessoa vê só o que marcou e abriu; recentes na ordem em que abriu', async () => {
    const one = await newPage('Um');
    const two = await newPage('Dois');
    for (const page of [one, two, one]) await as(bia, 'POST', `/pages/${page.id}/opened`);
    const marked = await as(bia, 'PUT', `/pages/${two.id}/marks`, { favorite: true });
    expect(await json<PageMarks>(marked)).toEqual({ favorite: true, following: false });
    expect(await shortcuts(bia)).toEqual({ favorites: [two.id], recent: [one.id, two.id] });
    expect(await shortcuts(leo)).toEqual({ favorites: [], recent: [] });
    expect((await as(bia, 'PUT', `/pages/${two.id}/marks`, {})).status).toBe(400);

    // Desmarcar mantém nas recentes; a página excluída some.
    await as(bia, 'PUT', `/pages/${two.id}/marks`, { favorite: false });
    await as(ana, 'DELETE', `/pages/${one.id}`);
    expect(await shortcuts(bia)).toEqual({ favorites: [], recent: [two.id] });
  });

  it('quem segue é avisado da publicação, menos quem pediu e quem aprovou', async () => {
    const { id } = await newPage('Seguida');
    for (const person of [ana, bia, leo])
      await as(person, 'PUT', `/pages/${id}/marks`, { following: true });
    await publish(bia, id);
    expect(await notices(leo, id)).toBe(1);
    expect(await notices(bia, id)).toBe(0);
    expect(await notices(ana, id)).toBe(0);
    await as(leo, 'PUT', `/pages/${id}/marks`, { following: false });
    const { revision } = await json<{ revision: { id: string } }>(
      await as(ana, 'GET', `/pages/${id}/staging`),
    );
    await write(id, revision.id);
    await publish(bia, id);
    expect(await notices(leo, id)).toBe(1);
  });

  it('space restrito some dos atalhos e para de avisar', async () => {
    const secret = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'RH' }));
    const { id } = await newPage('Salários', secret.id);
    await as(leo, 'PUT', `/pages/${id}/marks`, { favorite: true, following: true });
    await as(ana, 'PUT', `/spaces/${secret.id}/access`, { restricted: true, userIds: [] });
    expect((await shortcuts(leo)).favorites).not.toContain(id);
    expect((await as(leo, 'POST', `/pages/${id}/opened`)).status).toBe(404);
    await publish(ana, id);
    expect(await notices(leo, id)).toBe(0);
  });

  it('quem só vê o Publicado segue e favorita só páginas publicadas', async () => {
    const draft = await newPage('Rascunho');
    const official = await newPage('Oficial');
    await as(leo, 'PUT', `/pages/${draft.id}/marks`, { favorite: true });
    await publish(ana, official.id);
    await t.db
      .insert(schema.roleRestriction)
      .values({ workspaceId, role: 'viewer', permission: 'staging:read' });
    expect((await as(leo, 'PUT', `/pages/${draft.id}/marks`, { favorite: true })).status).toBe(404);
    const marks = { favorite: true, following: true };
    expect((await as(leo, 'PUT', `/pages/${official.id}/marks`, marks)).status).toBe(200);
    expect((await shortcuts(leo)).favorites).toEqual([official.id]);
    const { revision } = await json<{ revision: { id: string } }>(
      await as(ana, 'GET', `/pages/${official.id}/staging`),
    );
    await write(official.id, revision.id);
    await publish(bia, official.id);
    expect(await notices(leo, official.id)).toBe(1);
  });
});
