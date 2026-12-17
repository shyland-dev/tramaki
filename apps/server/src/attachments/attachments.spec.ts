import { randomBytes } from 'node:crypto';
import { MAX_ATTACHMENT_BYTES, type AttachmentInfo } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PNG } from '../testing/png.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { imageType } from './image-type.js';

describe('tipo da imagem pelo conteúdo', () => {
  it('confere a assinatura, não o nome', () => {
    expect(imageType(PNG)).toBe('image/png');
    expect(imageType(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="x"></svg>'))).toBe(
      'image/svg+xml',
    );
    expect(imageType(Buffer.from('<html><svg></svg></html>'))).toBeNull();
    expect(imageType(Buffer.from('texto'))).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('imagens e anexos (integração, ADR 0033)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let viewer: Person;
  let base: string;
  let spaceId: string;
  let pageId: string;

  const upload = (
    data: Buffer,
    { name = 'a.bin', person = owner, type = 'application/octet-stream', page = pageId } = {},
  ) =>
    fetch(`${t.url}${base}/pages/${page}/attachments?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { cookie: person.cookie, origin: t.url, 'content-type': type },
      body: new Uint8Array(data),
    });
  const open = (id: string, person = owner, headers: Record<string, string> = {}) =>
    fetch(`${t.url}/api/attachments/${id}`, { headers: { cookie: person.cookie, ...headers } });
  const info = async (response: Response) => (await response.json()) as AttachmentInfo;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    viewer = await t.signUp('Leitora');
    const workspace = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `anexos-${randomBytes(4).toString('hex')}` },
    });
    const { id } = (await workspace.json()) as { id: string };
    base = `/api/workspaces/${id}`;
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: viewer.email, role: 'viewer', organizationId: id },
    });
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: viewer.cookie,
      body: { invitationId: ((await invite.json()) as { id: string }).id },
    });
    const create = async (path: string, body: unknown) =>
      (
        (await (
          await t.request('POST', `${base}${path}`, { cookie: owner.cookie, body })
        ).json()) as { id: string }
      ).id;
    spaceId = await create('/spaces', { name: 'Guia' });
    pageId = await create(`/spaces/${spaceId}/pages`, { title: 'Um' });
  });
  afterAll(() => t?.close());

  it('imagem abre na página para quem lê, com 304 na segunda vez', async () => {
    const sent = await upload(PNG, { name: '../../tela ção.png' });
    expect(sent.status).toBe(201);
    const image = await info(sent);
    expect(image).toMatchObject({ name: 'tela ção.png', size: PNG.length, image: true });
    const response = await open(image.id, viewer);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toBe(
      `inline; filename="tela __o.png"; filename*=UTF-8''tela%20%C3%A7%C3%A3o.png`,
    );
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);
    const again = await open(image.id, viewer, {
      'if-none-match': response.headers.get('etag')!,
      // Sem isto o fetch do Node manda `no-cache`, o que o navegador não faz ao revalidar.
      'cache-control': 'max-age=0',
    });
    expect(again.status).toBe(304);
  });

  it('HTML e SVG nunca agem como página do Tramaki', async () => {
    const html = await info(await upload(Buffer.from('<script>1</script>'), { name: 'x.html' }));
    expect(html.image).toBe(false);
    const response = await open(html.id);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(response.headers.get('content-security-policy')).toContain('sandbox');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const svg = await info(await upload(Buffer.from('<svg onload="1"></svg>'), { name: 'x.svg' }));
    expect(svg.image).toBe(true);
    expect((await open(svg.id)).headers.get('content-disposition')).toMatch(/^attachment;/);
  });

  it('só quem escreve envia; só quem vê o space abre', async () => {
    expect((await upload(PNG, { person: viewer })).status).toBe(403);
    const { id } = await info(await upload(PNG));
    const stranger = await t.signUp('Outra');
    expect((await open(id, stranger)).status).toBe(404);
    expect((await open(randomBytes(8).toString('hex'))).status).toBe(404);
    const restricted = await t.request('PUT', `${base}/spaces/${spaceId}/access`, {
      cookie: owner.cookie,
      body: { restricted: true, userIds: [] },
    });
    expect(restricted.status).toBe(200);
    expect((await open(id, viewer)).status).toBe(404);
    expect((await open(id)).status).toBe(200);
  });

  it('recusa vazio, grande demais, outro tipo de corpo e página que não existe', async () => {
    expect((await upload(Buffer.alloc(0))).status).toBe(400);
    expect((await upload(Buffer.alloc(MAX_ATTACHMENT_BYTES + 1))).status).toBe(413);
    expect((await upload(PNG, { type: 'image/png' })).status).toBe(415);
    expect((await upload(PNG, { page: 'nao-existe' })).status).toBe(404);
  });
});
