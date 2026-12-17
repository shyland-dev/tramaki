import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type { PageNode, PushKey, Space } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

/** Navegador de mentira: as chaves que ele geraria e a leitura do aviso cifrado (RFC 8291). */
function device() {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys();
  const auth = randomBytes(16);
  const hkdf = (key: Buffer, salt: Buffer, info: Buffer, length: number) =>
    Buffer.from(hkdfSync('sha256', key, salt, info, length));
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString('hex')}`,
    keys: { p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') },
    read(body: Buffer) {
      const salt = body.subarray(0, 16);
      const sender = body.subarray(21, 86);
      const secret = hkdf(
        ecdh.computeSecret(sender),
        auth,
        Buffer.concat([Buffer.from('WebPush: info\0'), p256dh, sender]),
        32,
      );
      const decipher = createDecipheriv(
        'aes-128-gcm',
        hkdf(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
        hkdf(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
      );
      decipher.setAuthTag(body.subarray(-16));
      const plain = Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]);
      return JSON.parse(plain.subarray(0, -1).toString()) as {
        notification: { title: string; body: string; data: unknown };
      };
    },
  };
}

describe.skipIf(!hasDatabase)('avisos no aparelho (ADR 0037, integração)', () => {
  let t: TestApp;
  let ana: Awaited<ReturnType<TestApp['signUp']>>;
  let bia: Awaited<ReturnType<TestApp['signUp']>>;
  let base: string;
  let pageId: string;
  const sent: { url: string; body: Buffer }[] = [];
  let status = 201;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const subscribe = (cookie: string, phone: ReturnType<typeof device>, locale = 'pt-BR') =>
    t.request('PUT', '/api/me/push', {
      cookie,
      body: { endpoint: phone.endpoint, keys: phone.keys, locale },
    });
  const mention = () =>
    t.request('POST', `${base}/pages/${pageId}/comments`, {
      cookie: ana.cookie,
      body: { body: 'Segredo da empresa, @[Bia]' },
    });
  const saved = (endpoint: string) =>
    t.db
      .select()
      .from(schema.pushSubscription)
      .where(eq(schema.pushSubscription.endpoint, endpoint));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 700));

  beforeAll(async () => {
    // Banco próprio: a chave de assinatura é uma só por instalação.
    t = await createTestApp({
      isolated: true,
      pushFetch: async (url, init) => {
        sent.push({ url: String(url), body: Buffer.from(init!.body as Uint8Array) });
        return new Response(null, { status });
      },
    });
    ana = await t.signUp('Ana');
    bia = await t.signUp('Bia');
    const { id } = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: ana.cookie,
        body: { name: 'Docs', slug: 'docs' },
      }),
    );
    base = `/api/workspaces/${id}`;
    const invitation = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: ana.cookie,
        body: { email: bia.email, role: 'editor', organizationId: id },
      }),
    );
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: bia.cookie,
      body: { invitationId: invitation.id },
    });
    const space = await json<Space>(
      await t.request('POST', `${base}/spaces`, { cookie: ana.cookie, body: { name: 'Guias' } }),
    );
    const page = await json<PageNode>(
      await t.request('POST', `${base}/spaces/${space.id}/pages`, {
        cookie: ana.cookie,
        body: { title: 'Plano sigiloso' },
      }),
    );
    pageId = page.id;
    await settle();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('a chave é uma só, mesmo com pedidos ao mesmo tempo', async () => {
    const keys = await Promise.all(
      [ana, bia, ana].map(async ({ cookie }) =>
        json<PushKey>(await t.request('GET', '/api/me/push', { cookie })),
      ),
    );
    expect(new Set(keys.map((item) => item.publicKey)).size).toBe(1);
    expect(Buffer.from(keys[0]!.publicKey, 'base64url')).toHaveLength(65);
  });

  it('avisa o aparelho sem o texto nem o título da página, e abre na conversa', async () => {
    const phone = device();
    const tablet = device();
    expect((await subscribe(bia.cookie, phone)).status).toBe(204);
    await subscribe(bia.cookie, tablet, 'en');
    sent.length = 0;
    await mention();
    await settle();
    expect(sent.map((item) => item.url).sort()).toEqual([phone.endpoint, tablet.endpoint].sort());
    const { notification } = phone.read(sent.find((item) => item.url === phone.endpoint)!.body);
    expect(notification).toMatchObject({
      title: 'Docs',
      body: 'Ana mencionou você num comentário',
      data: {
        onActionClick: {
          default: { url: expect.stringMatching(`^/w/docs/p/${pageId}\\?comment=`) as string },
        },
      },
    });
    expect(JSON.stringify(notification)).not.toMatch(/sigiloso|Segredo/);
    const english = tablet.read(sent.find((item) => item.url === tablet.endpoint)!.body);
    expect(english.notification.body).toBe('Ana mentioned you in a comment');
    for (const { endpoint } of [phone, tablet])
      await t.request('DELETE', '/api/me/push', { cookie: bia.cookie, body: { endpoint } });
    expect(await saved(phone.endpoint)).toEqual([]);
  });

  it('esquece o aparelho que não existe mais, e guarda o que falhou por acaso', async () => {
    const phone = device();
    await subscribe(bia.cookie, phone);
    status = 500;
    await mention();
    await settle();
    expect(await saved(phone.endpoint)).toHaveLength(1);
    status = 410;
    await mention();
    await settle();
    expect(await saved(phone.endpoint)).toEqual([]);
    status = 201;
  });

  it('sair da conta para os avisos; outra conta no aparelho toma o lugar', async () => {
    const phone = device();
    await subscribe(bia.cookie, phone);
    await subscribe(ana.cookie, phone);
    expect(await saved(phone.endpoint)).toMatchObject([{ userId: ana.userId }]);
    // Só o dono tira o aparelho.
    const body = { endpoint: phone.endpoint };
    await t.request('DELETE', '/api/me/push', { cookie: bia.cookie, body });
    expect(await saved(phone.endpoint)).toHaveLength(1);
    await t.request('POST', '/api/auth/sign-out', { cookie: ana.cookie, body: {} });
    expect(await saved(phone.endpoint)).toEqual([]);
  });

  it('recusa endereço fora dos serviços de push e quem não entrou', async () => {
    const inside = { ...device(), endpoint: 'https://127.0.0.1/x' };
    expect((await subscribe(bia.cookie, inside)).status).toBe(400);
    expect((await t.request('GET', '/api/me/push')).status).toBe(401);
  });
});
