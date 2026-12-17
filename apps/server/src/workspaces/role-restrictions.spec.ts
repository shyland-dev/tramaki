import { randomBytes } from 'node:crypto';
import type {
  AuditEvent,
  PromotionDetail,
  PromotionRequest,
  RoleRestrictions,
  SpacePerson,
  WorkspaceAccess,
} from '@tramaki/shared';
import { describeAudit } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PromotionsService } from '../promotions/promotions.service.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe.skipIf(!hasDatabase)('permissões por papel no workspace (integração, ADR 0031)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  const people = {} as Record<'owner' | 'admin' | 'editor' | 'reviewer' | 'viewer', Person>;
  let workspaceId: string;
  let base: string;
  let spaceId: string;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const request = (method: string, path: string, person: Person, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, ...(body ? { body } : {}) });
  const set = (role: string, permission: string, allowed: boolean, person = people.admin) =>
    request('PUT', '/roles', person, { role, permission, allowed });

  async function newPage(person: Person) {
    const page = await json<{ id: string }>(
      await request('POST', `/spaces/${spaceId}/pages`, person, { title: `P ${suffix()}` }),
    );
    await request('POST', `/pages/${page.id}/revisions`, person, {
      content: doc(`texto ${suffix()}`),
      baseRevisionId: null,
    });
    return page.id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    for (const role of ['owner', 'admin', 'editor', 'reviewer', 'viewer'] as const)
      people[role] = await t.signUp(role);
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: people.owner.cookie,
          body: { name: 'Docs', slug: `ws-${suffix()}` },
        }),
      )
    ).id;
    base = `/api/workspaces/${workspaceId}`;
    for (const role of ['admin', 'editor', 'reviewer', 'viewer'] as const) {
      const { id } = await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/invite-member', {
          cookie: people.owner.cookie,
          body: { email: people[role].email, role, organizationId: workspaceId },
        }),
      );
      await t.request('POST', '/api/auth/organization/accept-invitation', {
        cookie: people[role].cookie,
        body: { invitationId: id },
      });
    }
    spaceId = (
      await json<{ id: string }>(
        await request('POST', '/spaces', people.owner, { name: 'Guia', slug: `s-${suffix()}` }),
      )
    ).id;
  });
  afterAll(() => t?.close());

  it('só admin e dono leem e mudam as permissões', async () => {
    for (const person of [people.editor, people.reviewer, people.viewer]) {
      expect((await request('GET', '/roles', person)).status).toBe(403);
      expect((await set('viewer', 'staging:read', false, person)).status).toBe(403);
    }
    const stranger = await t.signUp('Estranho');
    expect((await request('GET', '/roles', stranger)).status).toBe(404);
    expect(await json(await request('GET', '/roles', people.admin))).toEqual({
      viewer: [],
      editor: [],
      reviewer: [],
    });
  });

  it('recusa mexer no que sustenta as regras do produto', async () => {
    expect((await set('admin', 'workspace:manage', false)).status).toBe(400);
    expect((await set('reviewer', 'promotion:approve', false)).status).toBe(400);
    expect((await set('viewer', 'promotion:approve', true)).status).toBe(400);
    expect((await set('editor', 'staging:write', false)).status).toBe(400);
  });

  it('editor sem criar space nem excluir página; volta quando devolvem, e fica na atividade', async () => {
    const pageId = await newPage(people.editor);
    const off = await set('editor', 'space:create', false);
    expect((await json<RoleRestrictions>(off)).editor).toEqual(['space:create']);
    await set('editor', 'page:delete', false);
    await set('editor', 'page:delete', false); // repetido: não gera outro evento

    const space = { name: 'Outro', slug: `s-${suffix()}` };
    expect((await request('POST', '/spaces', people.editor, space)).status).toBe(403);
    expect((await request('DELETE', `/pages/${pageId}`, people.editor)).status).toBe(403);
    // O resto do papel continua, e os outros papéis não mudam.
    await newPage(people.editor);
    expect((await request('POST', '/spaces', people.reviewer, space)).status).toBe(201);
    const me = await json<WorkspaceAccess>(await request('GET', '/me', people.editor));
    expect(me.permissions).not.toContain('page:delete');
    expect(me.permissions).toContain('staging:write');

    await set('editor', 'space:create', true);
    await set('editor', 'page:delete', true);
    expect((await request('DELETE', `/pages/${pageId}`, people.editor)).status).toBe(204);

    const events = await json<AuditEvent[]>(await request('GET', '/activity', people.admin));
    const changes = events.filter((event) => event.action === 'workspace.permission_changed');
    expect(changes).toHaveLength(4);
    expect(describeAudit(changes.at(-1)!)).toBe('tirou do papel Editor a permissão “Criar spaces”');
  });

  it('a restrição é só deste workspace', async () => {
    await set('editor', 'space:create', false);
    const other = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: people.admin.cookie,
        body: { name: 'Outro', slug: `ws-${suffix()}` },
      }),
    );
    const roles = await t.request('GET', `/api/workspaces/${other.id}/roles`, {
      cookie: people.admin.cookie,
    });
    expect((await json<RoleRestrictions>(roles)).editor).toEqual([]);
    await set('editor', 'space:create', true);
  });

  it('leitor sem rascunhos lê só o publicado e some das menções', async () => {
    const published = await newPage(people.editor);
    const opened = await json<PromotionRequest>(
      await request('POST', `/pages/${published}/promotions`, people.editor, {}),
    );
    await request('POST', `/promotions/${opened.id}/approve`, people.reviewer, {});
    await set('viewer', 'staging:read', false);

    const viewer = people.viewer;
    for (const path of [
      '/spaces',
      '/pages',
      '/index',
      '/activity',
      '/promotions',
      `/pages/${published}`,
      `/pages/${published}/staging`,
      `/pages/${published}/revisions`,
      `/promotions/${opened.id}`,
      '/search?q=texto&stage=staging',
    ])
      expect([path, (await request('GET', path, viewer)).status]).toEqual([path, 403]);
    for (const path of [
      '/production',
      `/pages/${published}/production`,
      '/integrations',
      '/search?q=texto&stage=production',
      '/events/poll',
    ])
      expect([path, (await request('GET', path, viewer)).status]).toEqual([path, 200]);

    const names = async () =>
      (
        await json<SpacePerson[]>(await request('GET', `/spaces/${spaceId}/people`, people.editor))
      ).map((person) => person.name);
    expect(await names()).not.toContain('viewer');
    await set('viewer', 'staging:read', true);
    expect(await names()).toContain('viewer');
  });

  it('editor sem pedir publicação ainda escreve e pode cancelar o que já pediu', async () => {
    const pageId = await newPage(people.editor);
    const opened = await json<PromotionRequest>(
      await request('POST', `/pages/${pageId}/promotions`, people.editor, {}),
    );
    await set('editor', 'promotion:request', false);
    const other = await newPage(people.editor);
    expect((await request('POST', `/pages/${other}/promotions`, people.editor, {})).status).toBe(
      403,
    );
    expect(
      (await request('POST', `/promotions/${opened.id}/cancel`, people.editor, {})).status,
    ).toBe(200);
    await set('editor', 'promotion:request', true);
  });

  it('segunda pessoa: revisor não aprova o próprio pedido, nem o do seu agente de IA', async () => {
    await set('reviewer', 'promotion:approve-own', false);
    const { reviewer, owner } = people;
    const own = await newPage(reviewer);
    const mine = await json<PromotionRequest>(
      await request('POST', `/pages/${own}/promotions`, reviewer, {}),
    );
    const detail = await json<PromotionDetail>(
      await request('GET', `/promotions/${mine.id}`, reviewer),
    );
    expect(detail.own).toBe(true);
    const refused = await request('POST', `/promotions/${mine.id}/approve`, reviewer, {});
    expect(refused.status).toBe(403);
    expect((await json<{ code: string }>(refused)).code).toBe('own_request');
    expect((await request('POST', `/promotions/${mine.id}/approve`, owner, {})).status).toBe(200);

    const byAgent = await newPage(reviewer);
    const agentRequest = await t.app
      .get(PromotionsService)
      .request(
        workspaceId,
        byAgent,
        { type: 'agent', id: reviewer.userId, name: 'Agente (por reviewer)' },
        undefined,
      );
    const approve = () => request('POST', `/promotions/${agentRequest.id}/approve`, reviewer, {});
    expect((await approve()).status).toBe(403);

    // Pedido de outra pessoa continua com o revisor, e devolver a permissão libera o próprio.
    const others = await newPage(people.editor);
    const theirs = await json<PromotionRequest>(
      await request('POST', `/pages/${others}/promotions`, people.editor, {}),
    );
    expect((await request('POST', `/promotions/${theirs.id}/approve`, reviewer, {})).status).toBe(
      200,
    );
    await set('reviewer', 'promotion:approve-own', true);
    expect((await approve()).status).toBe(200);
  });
});
