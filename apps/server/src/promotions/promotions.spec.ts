import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type {
  AuditEvent,
  NotificationList,
  ProductionView,
  PromotionDetail,
  PromotionRequest,
  PublishedPage,
} from '@tramaki/shared';
import { toMarkdown } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestApp,
  hasDatabase,
  TEST_COLLAB_SECRET,
  type TestApp,
} from '../testing/test-app.js';
import { PromotionsService } from './promotions.service.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (...texts: string[]) => ({
  type: 'doc',
  content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

describe.skipIf(!hasDatabase)('promoção Staging → Produção (integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let editor: Person;
  let otherEditor: Person;
  let reviewer: Person;
  let viewer: Person;
  let workspaceId: string;
  let base: string;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const post = (path: string, person: Person, body?: unknown) =>
    t.request('POST', `${base}${path}`, { cookie: person.cookie, body: body ?? {} });
  const get = (path: string, person: Person) =>
    t.request('GET', `${base}${path}`, { cookie: person.cookie });

  async function invite(person: Person, role: string) {
    const created = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: owner.cookie,
        body: { email: person.email, role, organizationId: workspaceId },
      }),
    );
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: person.cookie,
      body: { invitationId: created.id },
    });
  }

  async function newPage(...texts: string[]) {
    const space = await json<{ id: string }>(
      await post('/spaces', owner, { name: 'Guia', slug: `s-${suffix()}` }),
    );
    const page = await json<{ id: string }>(
      await post(`/spaces/${space.id}/pages`, owner, { title: 'Roteiro' }),
    );
    if (texts.length)
      await post(`/pages/${page.id}/revisions`, editor, {
        content: doc(...texts),
        baseRevisionId: null,
      });
    return page.id;
  }

  /** Simula o collab: sessão aberta, conteúdo gravado e fechamento quando todos saem. */
  async function editLive(pageId: string, ...texts: string[]) {
    const session = await json<{ id: string }>(await post(`/pages/${pageId}/session`, editor));
    const content = doc(...texts);
    await t.db
      .update(schema.collabSession)
      .set({ contentJson: content, contentMd: toMarkdown(content), editorIds: [editor.userId] })
      .where(eq(schema.collabSession.id, session.id));
    return session.id;
  }

  const closeSession = (sessionId: string) =>
    fetch(`${t.url}/api/internal/collab/sessions/${sessionId}/close`, {
      method: 'POST',
      headers: { 'x-tramaki-collab-secret': TEST_COLLAB_SECRET },
    });

  const staging = (pageId: string) =>
    get(`/pages/${pageId}/staging`, viewer).then((response) =>
      json<{
        revision: { id: string; number: number } | null;
        production: { id: string; number: number } | null;
        promotion: PromotionRequest | null;
      }>(response),
    );

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    editor = await t.signUp('Edu');
    otherEditor = await t.signUp('Eva');
    reviewer = await t.signUp('Rita');
    viewer = await t.signUp('Leo');
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Docs', slug: `ws-${suffix()}` },
      }),
    );
    workspaceId = ws.id;
    base = `/api/workspaces/${ws.id}`;
    await invite(editor, 'editor');
    await invite(otherEditor, 'editor');
    await invite(reviewer, 'reviewer');
    await invite(viewer, 'viewer');
  });
  afterAll(() => t?.close());

  it('editor pede; só revisor aprova; a aprovação troca a Produção', async () => {
    const pageId = await newPage('Primeira versão');
    expect((await staging(pageId)).production).toBeNull();

    expect((await post(`/pages/${pageId}/promotions`, viewer)).status).toBe(403);
    const created = await post(`/pages/${pageId}/promotions`, editor, {
      message: '  Primeira publicação ',
    });
    expect(created.status).toBe(201);
    const request = await json<PromotionRequest>(created);
    expect(request).toMatchObject({
      status: 'open',
      message: 'Primeira publicação',
      revision: { number: 1 },
      base: null,
      requestedBy: { type: 'user', name: 'Edu' },
    });
    expect((await staging(pageId)).promotion?.id).toBe(request.id);

    // Diff contra a Produção (vazia) para o revisor ler.
    const detail = await json<PromotionDetail>(await get(`/promotions/${request.id}`, viewer));
    expect(detail).toMatchObject({ added: 1, removed: 0, production: null, outdated: false });

    // Quem edita não aprova, nem o próprio pedido.
    expect((await post(`/promotions/${request.id}/approve`, editor)).status).toBe(403);
    expect((await post(`/promotions/${request.id}/reject`, otherEditor)).status).toBe(403);

    const approved = await post(`/promotions/${request.id}/approve`, reviewer, {
      comment: 'Ok',
    });
    expect(approved.status).toBe(200);
    expect(await json<PromotionDetail>(approved)).toMatchObject({
      status: 'approved',
      decidedBy: { name: 'Rita' },
      decisionComment: 'Ok',
    });
    const after = await staging(pageId);
    expect(after.production?.id).toBe(request.revision.id);
    expect(after.promotion).toBeNull();

    // Já decidido: não decide de novo.
    const again = await post(`/promotions/${request.id}/approve`, owner);
    expect(again.status).toBe(409);
    expect((await json<{ code: string }>(again)).code).toBe('promotion_closed');

    // Nada mudou desde a publicação.
    const nothing = await post(`/pages/${pageId}/promotions`, editor);
    expect(nothing.status).toBe(409);
    expect((await json<{ code: string }>(nothing)).code).toBe('nothing_to_promote');

    const events = await json<AuditEvent[]>(await get(`/activity?category=promotions`, owner));
    expect(events.filter((event) => event.pageId === pageId).map((e) => e.action)).toEqual([
      'promotion.approved',
      'promotion.requested',
    ]);
  });

  it('o rascunho da sessão vira uma revisão imutável ao pedir', async () => {
    const pageId = await newPage('Base');
    const sessionId = await editLive(pageId, 'Base', 'Escrito ao vivo');
    // Com a sessão aberta também dá para pedir: vale o que o collab já gravou.
    const request = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    expect(request.revision).toMatchObject({ number: 2, origin: 'session' });
    expect((await staging(pageId)).revision?.number).toBe(2);

    // Pedir de novo sem mudanças devolve o mesmo pedido.
    const same = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    expect(same.id).toBe(request.id);

    // Mais edição: o pedido novo substitui o anterior.
    await t.db
      .update(schema.collabSession)
      .set({
        contentJson: doc('Base', 'Escrito ao vivo', 'Mais'),
        contentMd: 'Base\n\nEscrito ao vivo\n\nMais\n',
        updatedAt: new Date(),
      })
      .where(eq(schema.collabSession.id, sessionId));
    await closeSession(sessionId);
    const newer = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    expect(newer.revision.number).toBe(3);
    const old = await json<PromotionDetail>(await get(`/promotions/${request.id}`, viewer));
    expect(old.status).toBe('cancelled');
    const open = await json<PromotionRequest[]>(await get(`/promotions?pageId=${pageId}`, viewer));
    expect(open.map((item) => item.id)).toEqual([newer.id]);
  });

  it('recusar deixa a Produção como estava; cancelar só quem pediu ou um revisor', async () => {
    const pageId = await newPage('Texto');
    const first = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    const rejected = await post(`/promotions/${first.id}/reject`, reviewer, {
      comment: 'Falta revisar o título',
    });
    expect(await json<PromotionDetail>(rejected)).toMatchObject({
      status: 'rejected',
      decisionComment: 'Falta revisar o título',
    });
    expect((await staging(pageId)).production).toBeNull();

    const second = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    expect((await post(`/promotions/${second.id}/cancel`, otherEditor)).status).toBe(403);
    const cancelled = await post(`/promotions/${second.id}/cancel`, editor);
    expect((await json<PromotionDetail>(cancelled)).status).toBe('cancelled');
  });

  it('agente de IA nunca aprova, mesmo chamando o service direto (regra 3)', async () => {
    const pageId = await newPage('Texto do agente');
    const request = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    const service = t.app.get(PromotionsService);
    const agent = { type: 'agent' as const, id: null, name: 'Claude' };
    await expect(service.approve(workspaceId, request.id, agent, undefined)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.reject(workspaceId, request.id, agent, undefined)).rejects.toMatchObject({
      status: 403,
    });
    expect((await staging(pageId)).production).toBeNull();
  });

  describe('notificações (ADR 0028)', () => {
    const notices = async (person: Person, pageId: string) => {
      const response = await t.request('GET', '/api/me/notifications', { cookie: person.cookie });
      const { items } = await json<NotificationList>(response);
      return items.flatMap((item) =>
        'pageId' in item.data && item.data.pageId === pageId ? [item.type] : [],
      );
    };
    const ask = async (pageId: string, person: Person) =>
      json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, person));

    it('pedido avisa quem aprova, menos quem pediu; a decisão avisa quem pediu', async () => {
      const pageId = await newPage('Aprovar');
      const request = await ask(pageId, editor);
      expect(await notices(owner, pageId)).toEqual(['promotion.requested']);
      expect(await notices(reviewer, pageId)).toEqual(['promotion.requested']);
      for (const person of [editor, otherEditor, viewer])
        expect(await notices(person, pageId)).toEqual([]);

      await post(`/promotions/${request.id}/approve`, reviewer);
      expect(await notices(editor, pageId)).toEqual(['promotion.approved']);

      const rejected = await newPage('Recusar');
      await post(`/promotions/${(await ask(rejected, editor)).id}/reject`, reviewer);
      expect(await notices(editor, rejected)).toEqual(['promotion.rejected']);
    });

    it('quem aprova o próprio pedido não recebe aviso; cancelar não avisa ninguém', async () => {
      const own = await newPage('Próprio');
      await post(`/promotions/${(await ask(own, reviewer)).id}/approve`, reviewer);
      expect(await notices(reviewer, own)).toEqual([]);

      const canceled = await newPage('Cancelar');
      await post(`/promotions/${(await ask(canceled, editor)).id}/cancel`, reviewer);
      expect(await notices(editor, canceled)).toEqual([]);
    });

    it('space restrito: só avisa quem vê o space', async () => {
      const pageId = await newPage('Restrito');
      const [row] = await t.db
        .select({ spaceId: schema.page.spaceId })
        .from(schema.page)
        .where(eq(schema.page.id, pageId));
      const setAccess = (userIds: string[]) =>
        t.request('PUT', `${base}/spaces/${row!.spaceId}/access`, {
          cookie: owner.cookie,
          body: { restricted: true, userIds },
        });
      expect((await setAccess([editor.userId])).status).toBe(200);
      const { items } = await json<NotificationList>(
        await t.request('GET', '/api/me/notifications', { cookie: editor.cookie }),
      );
      const invitation = items.find((item) => item.type === 'space.invitation');
      await t.request('POST', `/api/me/space-invitations/${invitation!.data.invitationId}/accept`, {
        cookie: editor.cookie,
      });
      const request = await ask(pageId, editor);
      expect(await notices(reviewer, pageId)).toEqual([]);
      expect(await notices(owner, pageId)).toEqual(['promotion.requested']);

      // Quem pediu perdeu o acesso antes da decisão: não recebe o aviso.
      await setAccess([]);
      await post(`/promotions/${request.id}/approve`, owner);
      expect(await notices(editor, pageId)).toEqual([]);
    });

    it('pedido de agente avisa a pessoa dona dele, no pedido (se aprova) e na decisão', async () => {
      const service = t.app.get(PromotionsService);
      const agentOf = (person: Person) => ({
        type: 'agent' as const,
        id: person.userId,
        name: 'Agente',
      });
      const byReviewer = await newPage('Agente da revisora');
      await service.request(workspaceId, byReviewer, agentOf(reviewer), undefined);
      expect(await notices(reviewer, byReviewer)).toEqual(['promotion.requested']);

      const byEditor = await newPage('Agente do editor');
      const request = await service.request(workspaceId, byEditor, agentOf(editor), undefined);
      expect(await notices(editor, byEditor)).toEqual([]);
      await post(`/promotions/${request.id}/approve`, reviewer);
      expect(await notices(editor, byEditor)).toEqual(['promotion.approved']);
    });
  });

  it('pedidos de outro workspace não aparecem nem podem ser decididos', async () => {
    const pageId = await newPage('Isolado');
    const request = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    const stranger = await t.signUp('Fora');
    const other = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: stranger.cookie,
        body: { name: 'Outro', slug: `ws-${suffix()}` },
      }),
    );
    const foreign = await t.request(
      'POST',
      `/api/workspaces/${other.id}/promotions/${request.id}/approve`,
      {
        cookie: stranger.cookie,
        body: {},
      },
    );
    expect(foreign.status).toBe(404);
    expect((await staging(pageId)).production).toBeNull();
  });
  it('lê a Produção com ETag: 304 até outra revisão ser publicada', async () => {
    const pageId = await newPage('Versão 1');
    const read = (etag?: string) =>
      fetch(`${t.url}${base}/pages/${pageId}/production`, {
        headers: { cookie: viewer.cookie, ...(etag && { 'If-None-Match': etag }) },
      });
    const empty = await read();
    expect((await json<ProductionView>(empty)).revision).toBeNull();

    const first = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    await post(`/promotions/${first.id}/approve`, reviewer);
    const published = await read();
    const etag = published.headers.get('etag')!;
    expect(etag).toBeTruthy();
    expect(etag).not.toBe(empty.headers.get('etag'));
    expect(await json<ProductionView>(published)).toMatchObject({
      revision: { number: 1, contentMd: 'Versão 1\n' },
      approvedBy: { name: 'Rita' },
      promotionId: first.id,
    });
    expect((await read(etag)).status).toBe(304);

    // Editar o Staging não muda a Produção.
    await post(`/pages/${pageId}/revisions`, editor, {
      content: doc('Versão 2'),
      baseRevisionId: first.revision.id,
    });
    expect((await read(etag)).status).toBe(304);

    const second = await json<PromotionRequest>(await post(`/pages/${pageId}/promotions`, editor));
    await post(`/promotions/${second.id}/approve`, owner);
    const updated = await read(etag);
    expect(updated.status).toBe(200);
    expect((await json<ProductionView>(updated)).revision?.number).toBe(2);

    const pages = await json<PublishedPage[]>(await get('/production', viewer));
    const listed = pages.find((item) => item.pageId === pageId);
    expect(listed?.revisionNumber).toBe(2);
    // A aba Produção mostra título, space e quem aprovou sem outra chamada.
    expect(listed?.title).toBeTruthy();
    expect(listed?.spaceName).toBeTruthy();
    expect(listed?.approvedByName).toBeTruthy();
  });
});
