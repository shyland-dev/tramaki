import { randomBytes, randomUUID } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type { BlameView, PromotionRequest, Revision } from '@tramaki/shared';
import { documentText } from '@tramaki/shared/editor';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { namedStamps } from './blame.js';
import { RevisionsService } from './revisions.service.js';

const suffix = () => randomBytes(4).toString('hex');
const doc = (...paragraphs: string[]) => ({
  type: 'doc' as const,
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;
type Person = Awaited<ReturnType<TestApp['signUp']>>;

/**
 * "Ana:texto|Bia:texto": nome de quem escreveu cada trecho. Trechos seguidos da mesma pessoa contam como
 * um só: o carimbo é por minuto, e o teste pode passar na virada dele.
 */
function read(view: BlameView | null): string {
  if (!view) return '';
  const { text } = documentText(view.content);
  let at = 0;
  const parts: { name: string; text: string }[] = [];
  for (let i = 0; i < view.runs.length; i += 2) {
    const stamp = view.stamps[view.runs[i + 1]!]!;
    const name = stamp.name || (stamp.type === 'agent' ? 'agente' : '?');
    const piece = text.slice(at, (at += view.runs[i]!));
    const last = parts.at(-1);
    if (last?.name === name) last.text += piece;
    else parts.push({ name, text: piece });
  }
  expect(at).toBe(text.length);
  return parts.map((part) => `${part.name}:${part.text}`).join('|');
}

describe.skipIf(!hasDatabase)('autoria do texto (integração, ADR 0029)', () => {
  let t: TestApp;
  let ana: Person;
  let bia: Person;
  let workspaceId: string;
  let spaceId: string;
  let base: string;

  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });
  const blameOf = async (pageId: string, where: 'staging' | 'production', person = ana) =>
    (
      await json<{ blame: BlameView | null }>(
        await as(person, 'GET', `/pages/${pageId}/${where}/blame`),
      )
    ).blame;

  async function newPage(space = spaceId) {
    return (
      await json<{ id: string }>(
        await as(ana, 'POST', `/spaces/${space}/pages`, { title: `Guia ${suffix()}` }),
      )
    ).id;
  }
  async function save(person: Person, pageId: string, content: object) {
    const { revision } = await json<{ revision: Revision | null }>(
      await as(ana, 'GET', `/pages/${pageId}/staging`),
    );
    const response = await as(person, 'POST', `/pages/${pageId}/revisions`, {
      content,
      baseRevisionId: revision?.id ?? null,
    });
    expect(response.status).toBe(201);
    return json<Revision>(response);
  }
  /** Revisão como as de antes da autoria: sem `blame`. */
  const legacy = (
    pageId: string,
    number: number,
    person: Person,
    text: string,
    origin = 'manual',
  ) =>
    t.db.insert(schema.revision).values({
      id: randomUUID(),
      workspaceId,
      pageId,
      number,
      origin: origin as 'manual',
      contentJson: doc(text),
      contentMd: text,
      createdBy: person.userId,
      createdAt: new Date(Date.UTC(2026, 0, number)),
    });

  beforeAll(async () => {
    t = await createTestApp();
    ana = await t.signUp('Ana');
    bia = await t.signUp('Bia');
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: ana.cookie,
        body: { name: 'Docs', slug: `ws-${suffix()}` },
      }),
    );
    workspaceId = ws.id;
    base = `/api/workspaces/${ws.id}`;
    const invite = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: ana.cookie,
        body: { email: bia.email, role: 'editor', organizationId: ws.id },
      }),
    );
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: bia.cookie,
      body: { invitationId: invite.id },
    });
    spaceId = (
      await json<{ id: string }>(
        await as(ana, 'POST', '/spaces', { name: 'Base', slug: `s-${suffix()}` }),
      )
    ).id;
  });
  afterAll(() => t?.close());

  it('cada palavra fica com quem mexeu por último, no Staging e na Produção', async () => {
    const pageId = await newPage();
    expect(await blameOf(pageId, 'staging')).toBeNull();
    expect(await blameOf(pageId, 'production')).toBeNull();
    await save(ana, pageId, doc('A porta é 80 hoje.'));
    await save(bia, pageId, doc('A porta é 443 hoje.'));
    expect(read(await blameOf(pageId, 'staging'))).toBe('Ana:A porta é |Bia:443|Ana: hoje.\n');

    const request = await json<PromotionRequest>(
      await as(bia, 'POST', `/pages/${pageId}/promotions`, {}),
    );
    await as(ana, 'POST', `/promotions/${request.id}/approve`, {});
    // O Staging anda; a Produção continua com a autoria da versão aprovada.
    await save(ana, pageId, doc('A porta é 8443 hoje.'));
    const published = await blameOf(pageId, 'production', bia);
    expect(read(published)).toBe('Ana:A porta é |Bia:443|Ana: hoje.\n');
    expect(published!.revisionNumber).toBe(2);
    expect(read(await blameOf(pageId, 'staging'))).toBe('Ana:A porta é 8443 hoje.\n');
  });

  it('a sessão ao vivo começa com a autoria do texto e a revisão herda a do rascunho', async () => {
    const pageId = await newPage();
    await save(ana, pageId, doc('um dois'));
    const session = await json<{ id: string }>(await as(bia, 'POST', `/pages/${pageId}/session`));
    expect(read(await blameOf(pageId, 'staging'))).toBe('Ana:um dois\n');

    // O collab grava o rascunho com a autoria dele.
    const content = doc('um dois três');
    await t.db
      .update(schema.collabSession)
      .set({
        contentJson: content,
        contentMd: 'um dois três',
        blame: {
          stamps: [ana, bia].map(({ userId }) => ({
            type: 'user' as const,
            id: userId,
            name: '',
            at: '2026-12-16T10:00:00.000Z',
          })),
          runs: [7, 0, 5, 1, 1, 0],
        },
        editorIds: [bia.userId],
        status: 'finalized',
        updatedAt: new Date(),
      })
      .where(eq(schema.collabSession.id, session.id));
    expect(read(await blameOf(pageId, 'staging'))).toBe('Ana:um dois|Bia: três|Ana:\n');
    expect((await blameOf(pageId, 'staging'))!.revisionNumber).toBeNull();

    // Ana pede a publicação: a revisão é criada por ela, mas o texto continua de quem escreveu.
    const request = await json<PromotionRequest>(
      await as(ana, 'POST', `/pages/${pageId}/promotions`, {}),
    );
    await as(ana, 'POST', `/promotions/${request.id}/approve`, {});
    expect(read(await blameOf(pageId, 'production'))).toBe('Ana:um dois|Bia: três|Ana:\n');
  });

  it('edição de agente de IA aparece como do agente, só no que ele mudou', async () => {
    const pageId = await newPage();
    const { id } = await save(ana, pageId, doc('texto da Ana'));
    await t.app.get(RevisionsService).create({
      workspaceId,
      pageId,
      actor: { type: 'agent', id: ana.userId, name: 'Claude (por Ana)' },
      origin: 'mcp',
      content: doc('texto da Ana', 'do agente'),
      baseRevisionId: id,
    });
    const blame = await blameOf(pageId, 'staging');
    expect(read(blame)).toBe('Ana:texto da Ana\n|Claude (por Ana):do agente\n');
  });

  it('página antiga: a autoria é refeita comparando as revisões', async () => {
    const pageId = await newPage();
    await legacy(pageId, 1, ana, 'um dois');
    await legacy(pageId, 2, bia, 'um dois três');
    await legacy(pageId, 3, ana, 'um dois três quatro', 'mcp');
    // Revisão de sessão sem registro de quem editou: não credita quem pediu a publicação.
    await legacy(pageId, 4, ana, 'um dois três quatro cinco', 'session');
    const expected = 'Ana:um dois|Bia: três|agente: quatro|?: cinco|Ana:\n';
    const blame = await blameOf(pageId, 'staging');
    expect(read(blame)).toBe(expected);
    expect(blame!.stamps.find((stamp) => stamp.type === 'unknown')!.at).toBe(
      '2026-01-04T00:00:00.000Z',
    );
    // A próxima edição parte daí e já grava a autoria.
    await save(bia, pageId, doc('um dois três quatro cinco seis'));
    expect(read(await blameOf(pageId, 'staging'))).toBe(
      'Ana:um dois|Bia: três|agente: quatro|?: cinco|Bia: seis|Ana:\n',
    );
  });

  it('história longa sem autoria: para no limite e não inventa autor', async () => {
    const pageId = await newPage();
    for (let n = 1; n <= 34; n++)
      await legacy(pageId, n, n < 34 ? ana : bia, `base ${'x '.repeat(n)}fim`);
    const text = read(await blameOf(pageId, 'staging'));
    expect(text.startsWith('?:base')).toBe(true);
    expect(text).toContain('Bia:');
  });

  it('space restrito: quem não vê a página recebe 404 nas duas rotas', async () => {
    const space = await json<{ id: string }>(
      await as(ana, 'POST', '/spaces', {
        name: 'Segredo',
        slug: `s-${suffix()}`,
      }),
    );
    const pageId = await newPage(space.id);
    await save(ana, pageId, doc('segredo'));
    await as(ana, 'PUT', `/spaces/${space.id}/access`, { restricted: true, userIds: [] });
    const stranger = await t.signUp('Fora');
    for (const where of ['staging', 'production'])
      for (const person of [bia, stranger])
        expect((await as(person, 'GET', `/pages/${pageId}/${where}/blame`)).status).toBe(404);
    expect((await as(ana, 'GET', `/pages/${pageId}/staging/blame`)).status).toBe(200);
  });

  it('conta excluída fica sem id e sem nome, como no histórico', async () => {
    const gone = { type: 'user' as const, id: 'conta-excluida', name: '', at: null };
    expect(await namedStamps(t.db, [gone])).toEqual([{ ...gone, id: null }]);
  });
});
