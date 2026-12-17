import { randomBytes } from 'node:crypto';
import type {
  AttachmentInfo,
  PageNode,
  PagePublicLink,
  PromotionRequest,
  PublicLinks,
  SharedPage,
  Space,
} from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe.skipIf(!hasDatabase)('links públicos (ADR 0041, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let ana: Person;
  let bia: Person;
  let rui: Person;
  let workspaceId: string;
  let space: Space;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `/api/workspaces/${workspaceId}${path}`, { cookie: person.cookie, body });
  const open = (token: string, path = '') => t.request('GET', `/api/public/${token}${path}`);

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

  const newPage = async () =>
    json<PageNode>(
      await as(ana, 'POST', `/spaces/${space.id}/pages`, { title: `Guia ${suffix()}` }),
    );
  const upload = async (pageId: string) => {
    const response = await fetch(
      `${t.url}/api/workspaces/${workspaceId}/pages/${pageId}/attachments?name=foto.png`,
      {
        method: 'POST',
        headers: { cookie: ana.cookie, 'content-type': 'application/octet-stream' },
        body: PNG,
      },
    );
    return json<AttachmentInfo>(response);
  };
  const write = async (pageId: string, baseRevisionId: string | null, content: unknown[]) =>
    json<{ id: string }>(
      await as(ana, 'POST', `/pages/${pageId}/revisions`, {
        content: { type: 'doc', content },
        baseRevisionId,
      }),
    );
  const text = (value: string) => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });
  const image = (attachmentId: string) => ({ type: 'image', attrs: { attachmentId, alt: 'Foto' } });
  async function publish(pageId: string): Promise<void> {
    const request = await json<PromotionRequest>(
      await as(ana, 'POST', `/pages/${pageId}/promotions`, {}),
    );
    expect((await as(ana, 'POST', `/promotions/${request.id}/approve`, {})).status).toBe(200);
  }
  const published = async () => {
    const page = await newPage();
    await write(page.id, null, [text(`Texto ${suffix()}`)]);
    await publish(page.id);
    return page;
  };
  const allow = (enabled: boolean) => as(ana, 'PUT', '/public-links', { enabled });
  const create = async (person: Person, pageId: string) =>
    (await json<PagePublicLink>(await as(person, 'POST', `/pages/${pageId}/public-link`))).link!;

  beforeAll(async () => {
    t = await createTestApp();
    ana = await t.signUp('Ana');
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Links', slug: `links-${suffix()}` },
        }),
      )
    ).id;
    bia = await member('Bia', 'editor');
    rui = await member('Rui', 'reviewer');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(() => t?.close());

  it('vem desligado; só admin liga e só quem aprova cria', async () => {
    const page = await published();
    expect(await json<PublicLinks>(await as(ana, 'GET', '/public-links'))).toEqual({
      enabled: false,
      links: [],
    });
    expect((await as(ana, 'POST', `/pages/${page.id}/public-link`)).status).toBe(409);
    for (const person of [bia, rui]) {
      expect((await as(person, 'GET', '/public-links')).status).toBe(403);
      expect((await as(person, 'PUT', '/public-links', { enabled: true })).status).toBe(403);
    }
    expect((await allow(true)).status).toBe(200);

    expect((await as(bia, 'GET', `/pages/${page.id}/public-link`)).status).toBe(403);
    expect((await as(bia, 'POST', `/pages/${page.id}/public-link`)).status).toBe(403);
    const link = await create(rui, page.id);
    expect(link).toMatchObject({ createdBy: 'Rui' });
    expect(link.token.length).toBeGreaterThanOrEqual(32);
    expect((await create(ana, page.id)).token).toBe(link.token);
    const { links } = await json<PublicLinks>(await as(ana, 'GET', '/public-links'));
    expect(links).toMatchObject([{ pageId: page.id, title: page.title, createdBy: 'Rui' }]);

    // Página que só tem rascunho não ganha link.
    const draft = await newPage();
    await write(draft.id, null, [text('Rascunho')]);
    expect((await as(rui, 'POST', `/pages/${draft.id}/public-link`)).status).toBe(409);
  });

  it('sem conta, abre só a versão publicada, sem ids de páginas e pessoas', async () => {
    await allow(true);
    const other = await published();
    const page = await newPage();
    const photo = await upload(page.id);
    const secret = await upload(page.id);
    const first = await write(page.id, null, [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Veja ' },
          { type: 'pageLink', attrs: { pageId: other.id, label: other.title } },
          { type: 'mention', attrs: { userId: bia.userId, label: 'Bia' } },
        ],
      },
      image(photo.id),
    ]);
    await publish(page.id);
    await write(page.id, first.id, [text('Ainda em segredo'), image(secret.id)]);
    const { token } = await create(ana, page.id);

    const response = await open(token);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    const shared = await json<SharedPage>(response);
    expect(Object.keys(shared).sort()).toEqual(['content', 'publishedAt', 'title']);
    expect(shared.title).toBe(page.title);
    const raw = JSON.stringify(shared);
    expect(raw).toContain(other.title);
    for (const hidden of [other.id, bia.userId, workspaceId, 'segredo'])
      expect(raw).not.toContain(hidden);

    const file = await open(token, `/attachments/${photo.id}`);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(file.headers.get('content-security-policy')).toContain('sandbox');
    expect((await open(token, `/attachments/${secret.id}`)).status).toBe(404);
    // O endereço comum do arquivo continua pedindo conta.
    expect((await t.request('GET', `/api/attachments/${photo.id}`)).status).toBe(401);
    expect((await open('nao-existe')).status).toBe(404);
  });

  it('para de abrir ao revogar, bloquear, excluir ou restringir', async () => {
    await allow(true);
    const page = await published();
    const { token } = await create(ana, page.id);
    const status = async () => (await open(token)).status;
    expect(await status()).toBe(200);

    await allow(false);
    expect(await status()).toBe(404);
    await allow(true);
    expect(await status()).toBe(200);

    await as(ana, 'PUT', `/spaces/${space.id}/access`, { restricted: true, userIds: [] });
    expect(await status()).toBe(404);
    expect(
      await json<PagePublicLink>(await as(ana, 'GET', `/pages/${page.id}/public-link`)),
    ).toMatchObject({ available: false, link: { token } });
    await as(ana, 'PUT', `/spaces/${space.id}/access`, { restricted: false, userIds: [] });
    expect(await status()).toBe(200);

    await as(ana, 'DELETE', `/pages/${page.id}`);
    expect(await status()).toBe(404);
    // Na lixeira, o admin ainda revoga: restaurar a página não traz o link de volta.
    expect((await as(ana, 'DELETE', `/pages/${page.id}/public-link`)).status).toBe(200);
    expect(
      (await json<PublicLinks>(await as(ana, 'GET', '/public-links'))).links.map((l) => l.pageId),
    ).not.toContain(page.id);

    // Criar de novo troca o endereço.
    const again = await published();
    const old = await create(ana, again.id);
    await as(rui, 'DELETE', `/pages/${again.id}/public-link`);
    expect((await open(old.token)).status).toBe(404);
    expect((await create(rui, again.id)).token).not.toBe(old.token);
  });
});
