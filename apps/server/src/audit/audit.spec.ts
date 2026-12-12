import { randomBytes } from 'node:crypto';
import { eq, schema, sql } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

type Event = {
  action: string;
  actor: { name: string; type: string };
  target: { label: string };
  pageId: string | null;
  data: Record<string, unknown>;
};

describe.skipIf(!hasDatabase)('log de auditoria (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let editor: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let base: string;

  const activity = async (cookie: string, query = '') => {
    const response = await t.request('GET', `${base}/activity${query}`, { cookie });
    expect(response.status).toBe(200);
    return (await response.json()) as Event[];
  };

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `ws-${randomBytes(4).toString('hex')}` },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
    base = `/api/workspaces/${workspaceId}`;

    editor = await t.signUp('Bia');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: editor.email, role: 'editor', organizationId: workspaceId },
    });
    const { id } = (await invite.json()) as { id: string };
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: editor.cookie,
      body: { invitationId: id },
    });
  });
  afterAll(() => t?.close());

  it('registra criação do workspace, convite e entrada com o ator certo', async () => {
    const events = await activity(owner.cookie, '?category=members');
    expect(events.map((e) => [e.action, e.actor.name])).toEqual([
      ['member.joined', 'Bia'],
      ['invitation.created', 'Dona'],
    ]);
    expect(events[1]!.data).toEqual({ role: 'editor' });
    const all = await activity(owner.cookie);
    expect(all.at(-1)).toMatchObject({ action: 'workspace.created', actor: { name: 'Dona' } });
  });

  it('registra spaces, páginas e revisões com antes e depois e linhas do diff', async () => {
    const space = await t.request('POST', `${base}/spaces`, {
      cookie: editor.cookie,
      body: { name: 'Guia' },
    });
    const spaceId = ((await space.json()) as { id: string }).id;
    const page = await t.request('POST', `${base}/spaces/${spaceId}/pages`, {
      cookie: editor.cookie,
      body: { title: 'Rascunho' },
    });
    const pageId = ((await page.json()) as { id: string }).id;
    await t.request('PATCH', `${base}/pages/${pageId}`, {
      cookie: editor.cookie,
      body: { title: 'Instalação' },
    });
    const doc = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const first = await t.request('POST', `${base}/pages/${pageId}/revisions`, {
      cookie: editor.cookie,
      body: { content: doc('um'), baseRevisionId: null },
    });
    await t.request('POST', `${base}/pages/${pageId}/revisions`, {
      cookie: owner.cookie,
      body: { content: doc('dois'), baseRevisionId: ((await first.json()) as { id: string }).id },
    });

    const events = await activity(editor.cookie, `?pageId=${pageId}`);
    expect(events.map((e) => [e.action, e.actor.name, e.target.label])).toEqual([
      ['revision.created', 'Dona', 'Instalação'],
      ['revision.created', 'Bia', 'Instalação'],
      ['page.updated', 'Bia', 'Instalação'],
      ['page.created', 'Bia', 'Rascunho'],
    ]);
    expect(events[0]!.data).toMatchObject({ number: 2, origin: 'manual', added: 1, removed: 1 });
    expect(events[2]!.data).toMatchObject({ from: 'Rascunho', changes: ['title'] });

    const revisions = await activity(editor.cookie, '?category=revisions&limit=1');
    expect(revisions).toHaveLength(1);
    const older = await activity(
      editor.cookie,
      `?category=revisions&before=${encodeURIComponent((revisions[0] as unknown as { createdAt: string }).createdAt)}`,
    );
    expect(older[0]!.data).toMatchObject({ number: 1 });
  });

  it('troca de papel guarda o anterior; só quem gerencia membros vê esses eventos', async () => {
    const [member] = await t.db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(eq(schema.member.workspaceId, workspaceId))
      .orderBy(schema.member.createdAt)
      .offset(1)
      .limit(1);
    const changed = await t.request('POST', '/api/auth/organization/update-member-role', {
      cookie: owner.cookie,
      body: { memberId: member!.id, role: 'reviewer', organizationId: workspaceId },
    });
    expect(changed.status).toBe(200);
    const [latest] = await activity(owner.cookie, '?category=members');
    expect(latest).toMatchObject({
      action: 'member.role_changed',
      actor: { name: 'Dona' },
      target: { label: 'Bia' },
      data: { from: 'editor', to: 'reviewer' },
    });

    const seenByReviewer = await activity(editor.cookie);
    expect(seenByReviewer.some((e) => e.action.startsWith('member.'))).toBe(false);
    expect(seenByReviewer.some((e) => e.action.startsWith('invitation.'))).toBe(false);
  });

  it('quem não é membro recebe 404; o banco recusa UPDATE e DELETE', async () => {
    const stranger = await t.signUp('Estranha');
    const response = await t.request('GET', `${base}/activity`, { cookie: stranger.cookie });
    expect(response.status).toBe(404);
    // O Drizzle embrulha o erro; a mensagem do trigger vem no `cause`.
    const failure = (query: Promise<unknown>) =>
      query.then(
        () => '',
        (error: { cause?: { message?: string } }) => error.cause?.message ?? '',
      );
    expect(await failure(t.db.execute(sql`update audit_event set action = 'x'`))).toMatch(
      /append-only/,
    );
    expect(await failure(t.db.execute(sql`delete from audit_event`))).toMatch(/append-only/);
  });
});
