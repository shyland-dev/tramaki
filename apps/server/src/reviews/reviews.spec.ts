import { randomBytes } from 'node:crypto';
import { eq, schema, sql } from '@tramaki/db';
import type { NotificationList, PageNode, PageReview, Space } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { ReviewsService } from './reviews.service.js';

const suffix = () => randomBytes(4).toString('hex');
const days = (iso: string) => (Date.parse(iso) - Date.now()) / 86_400_000;

describe.skipIf(!hasDatabase)('responsável e prazo de revisão (ADR 0039, integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let ana: Person;
  let bia: Person;
  let leo: Person;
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

  const newPage = async () =>
    (
      await json<PageNode>(
        await as(ana, 'POST', `/spaces/${space.id}/pages`, { title: `Guia ${suffix()}` }),
      )
    ).id;
  const set = (person: Person, pageId: string, ownerId: string | null, months: number | null) =>
    as(person, 'PUT', `/pages/${pageId}/review`, { ownerId, months });
  const review = async (pageId: string) =>
    (await json<{ review: PageReview | null }>(await as(ana, 'GET', `/pages/${pageId}/review`)))
      .review;
  const expire = (pageId: string) =>
    t.db
      .update(schema.pageReview)
      .set({ dueAt: sql`now() - interval '1 day'` })
      .where(eq(schema.pageReview.pageId, pageId));
  const remind = () => t.app.get(ReviewsService).remind();
  const notices = async (person: Person, pageId: string) =>
    (
      await json<NotificationList>(
        await t.request('GET', '/api/me/notifications', { cookie: person.cookie }),
      )
    ).items.filter((item) => item.type === 'page.review_due' && item.data.pageId === pageId).length;

  beforeAll(async () => {
    t = await createTestApp();
    ana = await t.signUp('Ana');
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: ana.cookie,
          body: { name: 'Revisões', slug: `revisoes-${suffix()}` },
        }),
      )
    ).id;
    bia = await member('Bia', 'editor');
    leo = await member('Leo', 'viewer');
    space = await json<Space>(await as(ana, 'POST', '/spaces', { name: 'Guia' }));
  });
  afterAll(() => t?.close());

  it('define, muda e tira; Leitor não define', async () => {
    const pageId = await newPage();
    expect(await review(pageId)).toBeNull();
    expect((await set(leo, pageId, leo.userId, 1)).status).toBe(403);
    expect((await set(bia, pageId, null, 3)).status).toBe(400);
    expect((await set(bia, pageId, bia.userId, 5)).status).toBe(400);
    expect((await set(bia, pageId, (await t.signUp('Fora')).userId, 3)).status).toBe(400);

    expect((await set(bia, pageId, leo.userId, 3)).status).toBe(200);
    const first = (await review(pageId))!;
    expect(first).toMatchObject({ owner: { name: 'Leo' }, months: 3, overdue: false });
    expect(days(first.dueAt!)).toBeGreaterThan(85);

    // Trocar só o responsável mantém o prazo; trocar o intervalo muda.
    await set(bia, pageId, bia.userId, 3);
    expect(await review(pageId)).toMatchObject({ owner: { name: 'Bia' }, dueAt: first.dueAt });
    await set(bia, pageId, bia.userId, 1);
    expect(days((await review(pageId))!.dueAt!)).toBeLessThan(32);
    await set(bia, pageId, bia.userId, null);
    expect(await review(pageId)).toMatchObject({ months: null, dueAt: null });
    await set(bia, pageId, null, null);
    expect(await review(pageId)).toBeNull();
  });

  it('avisa o responsável uma vez quando vence, e revisar conta o prazo de novo', async () => {
    const pageId = await newPage();
    await set(ana, pageId, leo.userId, 6);
    await remind();
    expect(await notices(leo, pageId)).toBe(0);
    await expire(pageId);
    await remind();
    await remind();
    expect(await notices(leo, pageId)).toBe(1);
    expect(await notices(ana, pageId)).toBe(0);
    expect(await json<string[]>(await as(bia, 'GET', '/reviews/overdue'))).toContain(pageId);

    // O responsável marca, mesmo sendo Leitor.
    const done = await as(leo, 'POST', `/pages/${pageId}/review/done`);
    expect(done.status).toBe(201);
    expect((await json<{ review: PageReview }>(done)).review).toMatchObject({
      overdue: false,
      reviewed: { by: 'Leo' },
    });
    expect(await json<string[]>(await as(bia, 'GET', '/reviews/overdue'))).not.toContain(pageId);
    await expire(pageId);
    await remind();
    expect(await notices(leo, pageId)).toBe(2);
  });

  it('Leitor que não é o responsável não marca; página sem prazo também não', async () => {
    const pageId = await newPage();
    await set(ana, pageId, bia.userId, 1);
    expect((await as(leo, 'POST', `/pages/${pageId}/review/done`)).status).toBe(403);
    expect((await as(leo, 'POST', `/pages/${await newPage()}/review/done`)).status).toBe(409);
  });

  it('sem o responsável, avisa quem administra; na lixeira, espera', async () => {
    const pageId = await newPage();
    await set(ana, pageId, bia.userId, 1);
    await as(ana, 'PUT', `/spaces/${space.id}/access`, { restricted: true, userIds: [] });
    expect((await review(pageId))!.owner).toBeNull();
    expect((await as(bia, 'GET', `/pages/${pageId}/review`)).status).toBe(404);
    expect(await json<string[]>(await as(bia, 'GET', '/reviews/overdue'))).not.toContain(pageId);
    await expire(pageId);
    await as(ana, 'DELETE', `/pages/${pageId}`);
    await remind();
    expect(await notices(ana, pageId)).toBe(0);
    await t.db.update(schema.page).set({ deletedAt: null }).where(eq(schema.page.id, pageId));
    await remind();
    expect(await notices(ana, pageId)).toBe(1);
    expect(await notices(bia, pageId)).toBe(0);
  });
});
