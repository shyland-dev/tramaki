import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import { YDOC_FIELD } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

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

  it('finalizar junta o Yjs salvo com o de quem finaliza e gera revisão origin=session', async () => {
    const pageId = await newPage('Base');
    const session = (await (
      await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: owner.cookie })
    ).json()) as { id: string };
    // O collab gravou a edição da Bia; quem finaliza ainda tem a dele, não gravada.
    const withBia = new Y.Doc();
    Y.applyUpdate(withBia, (await storedYdoc(session.id))!);
    Y.applyUpdate(
      withBia,
      Buffer.from(clientUpdate(await storedYdoc(session.id), 'Bia escreveu'), 'base64'),
    );
    await t.db
      .update(schema.collabSession)
      .set({ ydoc: Y.encodeStateAsUpdate(withBia) })
      .where(eq(schema.collabSession.id, session.id));

    const finalize = (cookie: string, update: string) =>
      t.request('POST', `${base}/sessions/${session.id}/finalize`, { cookie, body: { update } });
    expect((await finalize(viewer.cookie, clientUpdate(null, null))).status).toBe(403);
    const response = await finalize(
      owner.cookie,
      clientUpdate(await storedYdoc(session.id), 'Ana escreveu'),
    );
    expect(response.status).toBe(201);
    const result = (await response.json()) as {
      session: { status: string };
      revision: { id: string; number: number };
    };
    expect(result.session.status).toBe('finalized');
    expect(result.revision.number).toBe(2);

    const revision = (await (
      await t.request('GET', `${base}/pages/${pageId}/revisions/${result.revision.id}`, {
        cookie: owner.cookie,
      })
    ).json()) as { origin: string; contentMd: string };
    expect(revision.origin).toBe('session');
    expect(revision.contentMd).toBe('Base\n\nBia escreveu\n\nAna escreveu\n');

    // Fechada: não finaliza de novo, o collab recusa e salvar à mão volta a valer.
    expect((await finalize(owner.cookie, clientUpdate(null, null))).status).toBe(409);
    expect(
      (
        await t.request('GET', `/api/collab/sessions/${session.id}/access`, {
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(409);
    const activity = (await (
      await t.request('GET', `${base}/activity?pageId=${pageId}`, { cookie: owner.cookie })
    ).json()) as { action: string }[];
    expect(activity.map((event) => event.action).slice(0, 3)).toEqual([
      'session.finalized',
      'revision.created',
      'session.started',
    ]);
  });

  it('finalizar sem mudanças fecha a sessão sem criar revisão', async () => {
    const pageId = await newPage('Igual');
    const session = (await (
      await t.request('POST', `${base}/pages/${pageId}/session`, { cookie: owner.cookie })
    ).json()) as { id: string };
    const response = await t.request('POST', `${base}/sessions/${session.id}/finalize`, {
      cookie: owner.cookie,
      body: { update: clientUpdate(await storedYdoc(session.id), null) },
    });
    expect(((await response.json()) as { revision: unknown }).revision).toBeNull();
    const revisions = (await (
      await t.request('GET', `${base}/pages/${pageId}/revisions`, { cookie: owner.cookie })
    ).json()) as unknown[];
    expect(revisions).toHaveLength(1);
  });
});
