import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import { COLLAB_SECRET_HEADER } from '@tramaki/shared';
import { YDOC_FIELD } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  createTestApp,
  hasDatabase,
  TEST_COLLAB_SECRET,
  type TestApp,
} from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** Simula o editor de quem finaliza: parte do Yjs salvo e acrescenta um parágrafo. */
function clientUpdate(stored: Uint8Array | null, text: string | null): string {
  const ydoc = new Y.Doc();
  if (stored) Y.applyUpdate(ydoc, stored);
  if (text) {
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText(text)]);
    const fragment = ydoc.getXmlFragment(YDOC_FIELD);
    fragment.insert(fragment.length, [paragraph]);
  }
  return Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64');
}

describe.skipIf(!hasDatabase)('sessões colaborativas (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let viewer: Awaited<ReturnType<TestApp['signUp']>>;
  let base: string;

  async function newPage(text: string | null) {
    const space = (await (
      await t.request('POST', `${base}/spaces`, {
        cookie: owner.cookie,
        body: { name: 'Guia', slug: `s-${suffix()}` },
      })
    ).json()) as { id: string };
    const page = (await (
      await t.request('POST', `${base}/spaces/${space.id}/pages`, {
        cookie: owner.cookie,
        body: { title: 'Roteiro' },
      })
    ).json()) as { id: string };
    if (text)
      await t.request('POST', `${base}/pages/${page.id}/revisions`, {
        cookie: owner.cookie,
        body: { content: doc(text), baseRevisionId: null },
      });
    return page.id;
  }

  const storedYdoc = async (sessionId: string) => {
    const [row] = await t.db
      .select({ ydoc: schema.collabSession.ydoc })
      .from(schema.collabSession)
      .where(eq(schema.collabSession.id, sessionId));
    return row?.ydoc ?? null;
  };

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    viewer = await t.signUp('Leitora');
    const ws = (await (
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Docs', slug: `ws-${suffix()}` },
      })
    ).json()) as { id: string };
    base = `/api/workspaces/${ws.id}`;
    const invite = (await (
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: owner.cookie,
        body: { email: viewer.email, role: 'viewer', organizationId: ws.id },
      })
    ).json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: viewer.cookie,
      body: { invitationId: invite.id },
    });
  });
  afterAll(() => t?.close());

  it('abre uma sessão por página; quem chega depois entra na mesma', async () => {
    const pageId = await newPage('Base');
    const first = await t.request('POST', `${base}/pages/${pageId}/session`, {
      cookie: owner.cookie,
    });
    expect(first.status).toBe(201);
    const again = await t.request('POST', `${base}/pages/${pageId}/session`, {
      cookie: owner.cookie,
    });
    expect(again.status).toBe(200);
    const a = (await first.json()) as { id: string; status: string };
    expect(((await again.json()) as { id: string }).id).toBe(a.id);
    expect(a.status).toBe('open');
    // O estado inicial nasce da revisão mais recente.
    expect(await storedYdoc(a.id)).not.toBeNull();
    const current = (await (
      await t.request('GET', `${base}/pages/${pageId}/session`, { cookie: viewer.cookie })
    ).json()) as { session: { id: string } };
    expect(current.session.id).toBe(a.id);
    // Leitora não abre sessão.
    expect(
      (await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: viewer.cookie }))
        .status,
    ).toBe(403);
  });

  it('com sessão aberta, salvar à mão dá 409 session_open', async () => {
    const pageId = await newPage('Base');
    const session = (await (
      await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: owner.cookie })
    ).json()) as { id: string };
    const staging = (await (
      await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: owner.cookie })
    ).json()) as { revision: { id: string } };
    const save = await t.request('POST', `${base}/pages/${pageId}/revisions`, {
      cookie: owner.cookie,
      body: { content: doc('à mão'), baseRevisionId: staging.revision.id },
    });
    expect(save.status).toBe(409);
    expect(await save.json()).toMatchObject({ code: 'session_open', sessionId: session.id });
  });

  it('acesso do collab: dona edita, leitora só vê, estranho não entra', async () => {
    const pageId = await newPage(null);
    const session = (await (
      await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: owner.cookie })
    ).json()) as { id: string };
    const access = (cookie: string) =>
      t.request('GET', `/api/collab/sessions/${session.id}/access`, { cookie });
    expect(await (await access(owner.cookie)).json()).toMatchObject({
      pageId,
      readOnly: false,
      user: { name: 'Dona' },
    });
    expect(await (await access(viewer.cookie)).json()).toMatchObject({ readOnly: true });
    const stranger = await t.signUp('Estranho');
    expect((await access(stranger.cookie)).status).toBe(404);
    expect((await t.request('GET', `/api/collab/sessions/${session.id}/access`)).status).toBe(401);
  });

  const open = async (pageId: string) =>
    (
      (await (
        await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: owner.cookie })
      ).json()) as { id: string }
    ).id;
  const close = (sessionId: string, secret = TEST_COLLAB_SECRET) =>
    fetch(`${t.url}/api/internal/collab/sessions/${sessionId}/close`, {
      method: 'POST',
      headers: { [COLLAB_SECRET_HEADER]: secret },
    });
  /** Simula o collab: grava o Yjs com uma edição e quem editou. */
  async function collabStores(sessionId: string, text: string, editorIds: string[]) {
    const update = Buffer.from(clientUpdate(await storedYdoc(sessionId), text), 'base64');
    const merged = new Y.Doc();
    Y.applyUpdate(merged, (await storedYdoc(sessionId))!);
    Y.applyUpdate(merged, update);
    await t.db
      .update(schema.collabSession)
      .set({ ydoc: Y.encodeStateAsUpdate(merged), editorIds })
      .where(eq(schema.collabSession.id, sessionId));
  }
  const activity = async (pageId: string) =>
    (await (
      await t.request('GET', `${base}/activity?pageId=${pageId}`, { cookie: owner.cookie })
    ).json()) as { action: string; actor: { name: string }; data: Record<string, unknown> }[];

  it('quando todos saem, a sessão fecha e fica como rascunho, sem gerar revisão', async () => {
    const pageId = await newPage('Base');
    const sessionId = await open(pageId);
    await collabStores(sessionId, 'Bia escreveu', [viewer.userId, owner.userId]);
    await t.db
      .update(schema.collabSession)
      .set({ contentMd: 'Base\n\nBia escreveu\n' })
      .where(eq(schema.collabSession.id, sessionId));

    // Só o collab, com o segredo, fecha sessão.
    expect((await close(sessionId, 'x'.repeat(64))).status).toBe(401);
    expect(
      (await fetch(`${t.url}/api/internal/collab/sessions/${sessionId}/close`, { method: 'POST' }))
        .status,
    ).toBe(401);
    const response = await close(sessionId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: true });

    // Nenhuma revisão nova; o rascunho do Staging tem o texto e quem editou.
    const staging = (await (
      await t.request('GET', `${base}/pages/${pageId}/staging`, { cookie: viewer.cookie })
    ).json()) as {
      revision: { number: number };
      draft: { status: string; contentMd: string; editors: { name: string }[] };
    };
    expect(staging.revision.number).toBe(1);
    expect(staging.draft).toMatchObject({
      status: 'finalized',
      contentMd: 'Base\n\nBia escreveu\n',
      editors: [{ name: 'Leitora' }, { name: 'Dona' }],
    });

    const events = await activity(pageId);
    expect(events[0]).toMatchObject({
      action: 'session.finalized',
      actor: { name: 'Sessão ao vivo' },
      data: { changed: true, added: 2, editors: ['Leitora', 'Dona'] },
    });
    const diff = (await (
      await t.request('GET', `${base}/sessions/${sessionId}/diff`, { cookie: viewer.cookie })
    ).json()) as { added: number; removed: number };
    expect(diff).toMatchObject({ added: 2, removed: 0 });

    // Idempotente; a sessão fechada não aceita mais ninguém.
    expect(await (await close(sessionId)).json()).toEqual({ changed: false });
    expect(
      (await t.request('GET', `/api/collab/sessions/${sessionId}/access`, { cookie: owner.cookie }))
        .status,
    ).toBe(409);

    // A próxima sessão continua do rascunho, não da revisão #1.
    const next = await open(pageId);
    expect(next).not.toBe(sessionId);
    const [row] = await t.db
      .select({ startMd: schema.collabSession.startMd, ydoc: schema.collabSession.ydoc })
      .from(schema.collabSession)
      .where(eq(schema.collabSession.id, next));
    expect(row!.startMd).toBe('Base\n\nBia escreveu\n');
    const doc = new Y.Doc();
    Y.applyUpdate(doc, row!.ydoc!);
    expect(doc.getXmlFragment(YDOC_FIELD).length).toBe(2);
  });

  it('sessão sem edição fecha sem mudança registrada', async () => {
    const pageId = await newPage('Igual');
    const sessionId = await open(pageId);
    expect(await (await close(sessionId)).json()).toEqual({ changed: false });
    const events = await activity(pageId);
    expect(events[0]).toMatchObject({ action: 'session.finalized', data: { changed: false } });
  });
});
