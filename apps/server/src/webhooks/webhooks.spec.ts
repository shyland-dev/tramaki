import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq, schema } from '@tramaki/db';
import type { PageNode, PromotionRequest, Space, WebhookList } from '@tramaki/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, ORIGIN, type TestApp } from '../testing/test-app.js';
import { WebhooksService } from './webhooks.service.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('avisos externos (ADR 0042, integração)', () => {
  let t: TestApp;
  let server: Server;
  let target: string;
  let status = 200;
  let received: { headers: IncomingHttpHeaders; body: string }[] = [];
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let ana: Person;
  let bia: Person;
  let workspaceId: string;
  let slug: string;
  let space: Space;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `/api/workspaces/${workspaceId}${path}`, { cookie: person.cookie, body });
  const hooks = (method = 'GET', path = '', body?: unknown) =>
    as(ana, method, `/webhooks${path}`, body);
  const input = (over: object = {}) => ({
    kind: 'custom',
    name: 'Robô',
    url: target,
    events: ['page.published', 'publication.requested'],
    ...over,
  });
  const create = async (over: object = {}) => {
    const list = await json<WebhookList>(await hooks('POST', '', input(over)));
    return { ...list.webhooks.at(-1)!, secret: list.secret! };
  };
  const only = async () => (await json<WebhookList>(await hooks())).webhooks[0]!;
  const deliver = () => t.app.get(WebhooksService).deliver();

  async function publish(spaceId = space.id, approve = true): Promise<PageNode> {
    const page = await json<PageNode>(
      await as(ana, 'POST', `/spaces/${spaceId}/pages`, { title: `Guia ${suffix()}` }),
    );
    await as(ana, 'POST', `/pages/${page.id}/revisions`, {
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: suffix() }] }],
      },
      baseRevisionId: null,
    });
    const request = await json<PromotionRequest>(
      await as(ana, 'POST', `/pages/${page.id}/promotions`, {}),
    );
    if (approve) await as(ana, 'POST', `/promotions/${request.id}/approve`, {});
    return page;
  }

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        received.push({ headers: request.headers, body });
        response.writeHead(status).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    target = `http://127.0.0.1:${(server.address() as AddressInfo).port}/aviso?chave=segredo`;
    // Banco próprio: a fila é da instalação inteira, e os outros testes também publicam.
    t = await createTestApp({ webhookPrivate: true, isolated: true });
    ana = await t.signUp('Ana');
    bia = await t.signUp('Bia');
    slug = `avisos-${suffix()}`;
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Avisos', slug },
        }),
      )
    ).id;
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(async () => {
    await t?.close();
    server.close();
  });
  beforeEach(async () => {
    await t.db.delete(schema.webhook);
    received = [];
    status = 200;
  });

  it('só admin mexe, e o endereço e a chave não voltam', async () => {
    expect((await as(bia, 'GET', '/webhooks')).status).toBe(404);
    const hook = await create();
    expect(hook.secret).toMatch(/^whsec_/);
    const raw = await (await hooks()).text();
    expect(raw).not.toContain('segredo');
    expect(raw).not.toContain('whsec_');
    const [row] = await t.db.select().from(schema.webhook);
    expect(JSON.stringify(row)).not.toMatch(/segredo|whsec_/);

    expect((await hooks('POST', '', input({ kind: 'slack' }))).status).toBe(400);
    expect((await hooks('POST', '', input({ events: [] }))).status).toBe(400);
    // Sem `url`, continua valendo o endereço salvo.
    const fields = { name: 'Outro nome', events: ['page.published'] };
    const changed = await json<WebhookList>(await hooks('PUT', `/${hook.id}`, fields));
    expect(changed.webhooks[0]).toMatchObject({ name: 'Outro nome', host: hook.host });
    expect((await hooks('POST', `/${hook.id}/test`)).status).toBe(200);
    expect(received).toHaveLength(1);
    expect(await json<WebhookList>(await hooks('DELETE', `/${hook.id}`))).toEqual({ webhooks: [] });
    expect((await hooks('POST', `/${hook.id}/test`)).status).toBe(404);
  });

  it('pedido e publicação saem assinados, cada um uma vez', async () => {
    const { secret } = await create();
    const page = await publish();
    await deliver();
    await deliver();
    expect(received).toHaveLength(2);
    const bodies = received.map(({ body }) => JSON.parse(body) as Record<string, unknown>);
    const published = bodies.find(({ type }) => type === 'page.published')!;
    expect(bodies.map(({ type }) => type).sort()).toEqual([
      'page.published',
      'publication.requested',
    ]);
    expect(published['data']).toMatchObject({
      url: `${ORIGIN}/w/${slug}/p/${page.id}/prod`,
      page: { id: page.id, title: page.title },
      space: { name: 'Guia' },
      revision: 1,
      by: 'Ana',
    });
    for (const { headers, body } of received) {
      const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
      const signed = `${String(headers['webhook-id'])}.${String(headers['webhook-timestamp'])}.${body}`;
      expect(headers['webhook-signature']).toBe(
        `v1,${createHmac('sha256', key).update(signed).digest('base64')}`,
      );
    }
    expect(await only()).toMatchObject({ error: null, pending: 0 });
  });

  it('respeita os eventos escolhidos e os spaces restritos', async () => {
    await create({ events: ['page.published'] });
    await publish(space.id, false);
    await deliver();
    expect(received).toHaveLength(0);

    const secret = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Diretoria' }));
    await as(ana, 'PUT', `/spaces/${secret.id}/access`, { restricted: true, userIds: [] });
    await publish(secret.id);
    await deliver();
    expect(received).toHaveLength(0);
    await create({ events: ['page.published'], includeRestricted: true });
    await publish(secret.id);
    await deliver();
    expect(received).toHaveLength(1);
  });

  it('tenta de novo quando o destino falha, com o mesmo id, e desiste do que foi recusado', async () => {
    await create({ events: ['page.published'] });
    status = 503;
    await publish();
    await deliver();
    expect(await only()).toMatchObject({ error: 'rejected', httpStatus: 503, pending: 1 });
    await deliver();
    expect(received).toHaveLength(1); // ainda não é hora

    const due = () => t.db.update(schema.webhookDelivery).set({ nextAt: new Date(0) });
    status = 200;
    await due();
    await deliver();
    expect(await only()).toMatchObject({ error: null, httpStatus: null, pending: 0 });
    expect(received[1]!.headers['webhook-id']).toBe(received[0]!.headers['webhook-id']);

    status = 404;
    await publish();
    await deliver();
    expect(await only()).toMatchObject({ error: 'rejected', httpStatus: 404, pending: 0 });

    // Esgota as tentativas.
    status = 500;
    await publish();
    for (let attempt = 1; attempt <= 5; attempt++) {
      await deliver();
      expect((await only()).pending).toBe(attempt < 5 ? 1 : 0);
      await due();
    }
  });

  it('sem liberar a rede interna, o aviso não sai', async () => {
    const closed = await createTestApp();
    try {
      const person = await closed.signUp('Caio');
      const request = (method: string, path: string, body?: unknown) =>
        closed.request(method, path, { cookie: person.cookie, body });
      const { id } = await json<{ id: string }>(
        await request('POST', '/api/auth/organization/create', {
          name: 'Fechado',
          slug: `fechado-${suffix()}`,
        }),
      );
      const base = `/api/workspaces/${id}/webhooks`;
      const list = await json<WebhookList>(await request('POST', base, input()));
      const tested = await json<WebhookList>(
        await request('POST', `${base}/${list.webhooks[0]!.id}/test`),
      );
      expect(tested.webhooks[0]).toMatchObject({ error: 'blocked' });
      expect(received).toHaveLength(0);
      await closed.db.delete(schema.webhook).where(eq(schema.webhook.workspaceId, id));
    } finally {
      await closed.close();
    }
  });
});
