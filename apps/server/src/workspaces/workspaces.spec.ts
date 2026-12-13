import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const slug = () => `ws-${randomBytes(4).toString('hex')}`;

describe.skipIf(!hasDatabase)('workspaces, convites e papéis (integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: slug() },
    });
    expect(created.status).toBe(200);
    workspaceId = ((await created.json()) as { id: string }).id;
  });
  afterAll(() => t?.close());

  // Convida e aceita; devolve o cookie do novo membro.
  async function addMember(role: string) {
    const person = await t.signUp(role);
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: person.email, role, organizationId: workspaceId },
    });
    expect(invite.status).toBe(200);
    const { id } = (await invite.json()) as { id: string };
    const accept = await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: person.cookie,
      body: { invitationId: id },
    });
    expect(accept.status).toBe(200);
    return person;
  }

  const access = async (cookie: string) =>
    t.request('GET', `/api/workspaces/${workspaceId}/me`, { cookie });

  it('quem cria o workspace vira owner com todas as permissões', async () => {
    const response = await access(owner.cookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { role: string; permissions: string[] };
    expect(body.role).toBe('owner');
    expect(body.permissions).toContain('members:manage');
  });

  it('recusa slug inválido', async () => {
    const response = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'X', slug: 'Slug Inválido' },
    });
    expect(response.status).toBe(400);
  });

  it('convidado vira membro com o papel do convite', async () => {
    const editor = await addMember('editor');
    const body = (await (await access(editor.cookie)).json()) as {
      role: string;
      permissions: string[];
    };
    expect(body.role).toBe('editor');
    expect(body.permissions).toContain('staging:write');
    expect(body.permissions).not.toContain('promotion:approve');
  });

  it('quem não é membro recebe 404 (escopo por workspace)', async () => {
    const stranger = await t.signUp('Estranho');
    expect((await access(stranger.cookie)).status).toBe(404);
    const members = await t.request(
      'GET',
      `/api/auth/organization/list-members?organizationId=${workspaceId}`,
      {
        cookie: stranger.cookie,
      },
    );
    expect(members.ok).toBe(false);
  });

  it('editor e reviewer não convidam; só admin e owner', async () => {
    for (const role of ['editor', 'reviewer']) {
      const member = await addMember(role);
      const invite = await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: member.cookie,
        body: {
          email: `x-${randomBytes(4).toString('hex')}@example.com`,
          role: 'viewer',
          organizationId: workspaceId,
        },
      });
      expect(invite.status).toBe(403);
    }
    const admin = await addMember('admin');
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: admin.cookie,
      body: {
        email: `y-${randomBytes(4).toString('hex')}@example.com`,
        role: 'viewer',
        organizationId: workspaceId,
      },
    });
    expect(invite.status).toBe(200);
  });

  it('ninguém vira owner por convite ou troca de papel', async () => {
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: {
        email: `z-${randomBytes(4).toString('hex')}@example.com`,
        role: 'owner',
        organizationId: workspaceId,
      },
    });
    expect(invite.status).toBe(403);

    const viewer = await addMember('viewer');
    const members = (await (
      await t.request('GET', `/api/auth/organization/list-members?organizationId=${workspaceId}`, {
        cookie: owner.cookie,
      })
    ).json()) as { members: { id: string; userId: string }[] };
    const memberId = members.members.find((m) => m.userId === viewer.userId)!.id;
    const update = await t.request('POST', '/api/auth/organization/update-member-role', {
      cookie: owner.cookie,
      body: { memberId, role: 'owner', organizationId: workspaceId },
    });
    expect(update.status).toBe(403);
  });

  it('mostra o convite sem sessão e diz se a conta já existe', async () => {
    const email = `novo-${randomBytes(4).toString('hex')}@example.com`;
    const invite = await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email, role: 'editor', organizationId: workspaceId },
    });
    const { id } = (await invite.json()) as { id: string };

    const preview = await t.request('GET', `/api/invitations/${id}`);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      id,
      email,
      role: 'editor',
      workspaceName: 'Docs',
      inviterName: 'Dona',
      accountExists: false,
      state: 'pending',
    });

    await t.signUp('Nova', email);
    const after = (await (await t.request('GET', `/api/invitations/${id}`)).json()) as {
      accountExists: boolean;
    };
    expect(after.accountExists).toBe(true);
  });

  it('convite inexistente responde 404', async () => {
    expect((await t.request('GET', '/api/invitations/nao-existe')).status).toBe(404);
  });
});
