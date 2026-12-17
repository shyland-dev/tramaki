import { randomBytes } from 'node:crypto';
import type { AuditEvent, PageNode, PageTemplate, Revision, Space } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

const suffix = () => randomBytes(4).toString('hex');

describe.skipIf(!hasDatabase)('modelos de página (ADR 0038, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let ana: Person;
  let bia: Person;
  let caio: Person;
  let leitor: Person;
  let workspaceId: string;
  let space: Space;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `/api/workspaces/${workspaceId}${path}`, { cookie: person.cookie, body });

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

  const create = (person: Person, templateId?: string, spaceId = space.id) =>
    as(person, 'POST', `/spaces/${spaceId}/pages`, { title: `Página ${suffix()}`, templateId });
  const markdownOf = async (pageId: string) =>
    (await json<{ revision: Revision | null }>(await as(ana, 'GET', `/pages/${pageId}/staging`)))
      .revision?.contentMd;

  async function pageWith(content: object[], spaceId = space.id): Promise<string> {
    const { id } = await json<PageNode>(await create(ana, undefined, spaceId));
    const saved = await as(ana, 'POST', `/pages/${id}/revisions`, {
      content: { type: 'doc', content },
      baseRevisionId: null,
    });
    expect(saved.status).toBe(201);
    return id;
  }
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

  beforeAll(async () => {
    t = await createTestApp();
    ana = await t.signUp('Ana');
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Modelos', slug: `modelos-${suffix()}` },
        }),
      )
    ).id;
    bia = await member('Bia', 'editor');
    caio = await member('Caio', 'editor');
    leitor = await member('Leo', 'viewer');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(() => t?.close());

  it('modelo do app preenche o rascunho da página nova, e nada é publicado', async () => {
    const page = await json<PageNode>(await create(bia, 'adr.pt-BR'));
    expect(await markdownOf(page.id)).toContain('## Alternativas');
    const { production } = await json<{ production: unknown }>(
      await as(ana, 'GET', `/pages/${page.id}/staging`),
    );
    expect(production).toBeNull();
    expect(await markdownOf((await json<PageNode>(await create(bia, 'adr.en'))).id)).toContain(
      '## Alternatives',
    );
  });

  it('modelo do workspace: copia o rascunho sem anexos, e quem escreve usa', async () => {
    const pageId = await pageWith([
      paragraph('Passo a passo'),
      { type: 'image', attrs: { attachmentId: 'a1', alt: 'tela' } },
      { type: 'blockquote', content: [{ type: 'attachment', attrs: { attachmentId: 'a2' } }] },
    ]);
    const response = await as(bia, 'POST', '/templates', { name: 'Guia padrão', pageId });
    expect(response.status).toBe(201);
    const template = await json<PageTemplate>(response);
    expect((await as(caio, 'POST', '/templates', { name: 'Guia padrão', pageId })).status).toBe(
      409,
    );

    expect(await json<PageTemplate[]>(await as(caio, 'GET', '/templates'))).toEqual([
      { id: template.id, name: 'Guia padrão', createdBy: 'Bia', canDelete: false },
    ]);
    const created = await json<PageNode>(await create(caio, template.id));
    expect((await markdownOf(created.id))?.trim()).toMatch(/^Passo a passo\s*>?$/);

    // Só quem criou, ou admin e dono, exclui; as páginas feitas com ele ficam.
    expect((await as(caio, 'DELETE', `/templates/${template.id}`)).status).toBe(403);
    expect((await as(ana, 'DELETE', `/templates/${template.id}`)).status).toBe(204);
    expect(await markdownOf(created.id)).toContain('Passo a passo');
    const events = await json<{ items: AuditEvent[] } | AuditEvent[]>(
      await as(ana, 'GET', '/activity'),
    );
    const actions = (Array.isArray(events) ? events : events.items).map((event) => event.action);
    expect(actions).toEqual(expect.arrayContaining(['template.created', 'template.deleted']));
  });

  it('modelo inexistente ou página vazia é recusado sem deixar página para trás', async () => {
    const count = async () =>
      (await json<PageNode[]>(await as(ana, 'GET', `/spaces/${space.id}/pages`))).length;
    const before = await count();
    expect((await create(ana, 'nao-existe')).status).toBe(404);
    expect(await count()).toBe(before);
    const { id: pageId } = await json<PageNode>(await create(ana));
    expect((await as(ana, 'POST', '/templates', { name: 'Vazio', pageId })).status).toBe(400);
  });

  it('Leitor, outro workspace e space restrito ficam de fora', async () => {
    expect((await as(leitor, 'GET', '/templates')).status).toBe(403);
    const secret = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'RH' }));
    const pageId = await pageWith([paragraph('Sigiloso')], secret.id);
    await as(ana, 'PUT', `/spaces/${secret.id}/access`, { restricted: true, userIds: [] });
    expect((await as(bia, 'POST', '/templates', { name: 'RH', pageId })).status).toBe(404);

    const mine = await json<PageTemplate>(
      await as(ana, 'POST', '/templates', { name: 'Da Ana', pageId }),
    );
    const eva = await t.signUp('Eva');
    const other = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: eva.cookie,
        body: { name: 'Outro', slug: `outro-${suffix()}` },
      }),
    );
    const otherBase = `/api/workspaces/${other.id}`;
    const otherSpace = await json<Space>(
      await t.request('POST', `${otherBase}/spaces`, { cookie: eva.cookie, body: { name: 'X' } }),
    );
    const stolen = await t.request('POST', `${otherBase}/spaces/${otherSpace.id}/pages`, {
      cookie: eva.cookie,
      body: { title: 'Y', templateId: mine.id },
    });
    expect(stolen.status).toBe(404);
    expect((await as(eva, 'GET', '/templates')).status).toBe(404);
  });
});
