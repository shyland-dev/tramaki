import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { FakeGitHost } from '../testing/git.js';
import type { Bitbucket } from './bitbucket.js';
import { OAuthRevokedError } from './oauth.js';

/** Bitbucket falso: o code "ok" liga a conta "acme", que enxerga só o repositório acme/api. */
const fakeBitbucket: Bitbucket = {
  authorizeUrl: (state) => `https://bitbucket.org/site/oauth2/authorize?state=${state}`,
  connect: async (code) =>
    code === 'ok' ? { externalId: '{uuid-1}', account: 'acme', refreshToken: 'refresh-bb' } : null,
  refresh: async (token) => {
    if (token !== 'refresh-bb') throw new OAuthRevokedError();
    return { accessToken: 'access-bb', refreshToken: 'refresh-bb', expiresIn: 7200 };
  },
  details: async (token, ref) =>
    token === 'access-bb' && ref.repo === 'api'
      ? {
          title: `PR ${ref.number}`,
          state: ref.number === 2 ? 'closed' : 'merged',
          ...(ref.number === 2 ? { stateLabel: 'Recusado' } : {}),
          person: 'Ana',
        }
      : null,
  git: () => new FakeGitHost(),
};

describe.skipIf(!hasDatabase)('integração com o Bitbucket (ADR 0019)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let slug: string;

  beforeAll(async () => {
    t = await createTestApp({ bitbucket: fakeBitbucket });
    owner = await t.signUp('Dona');
    slug = `bb-${randomBytes(4).toString('hex')}`;
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
  });
  afterAll(() => t?.close());

  const base = () => `/api/workspaces/${workspaceId}/integrations`;
  const callback = async (provider: string, query: Record<string, string>) => {
    const response = await fetch(
      `${t.url}/api/integrations/${provider}/callback?${new URLSearchParams(query).toString()}`,
      { headers: { cookie: owner.cookie }, redirect: 'manual' },
    );
    return response.status === 302 ? response.headers.get('location') : response.status;
  };
  const state = async () => {
    const response = await t.request('POST', `${base()}/bitbucket/install`, {
      cookie: owner.cookie,
    });
    const { url } = (await response.json()) as { url: string };
    return new URL(url).searchParams.get('state')!;
  };
  const preview = async (url: string) =>
    (await (
      await t.request('GET', `${base()}/preview?url=${encodeURIComponent(url)}`, {
        cookie: owner.cookie,
      })
    ).json()) as Record<string, unknown>;

  it('Jira sem configuração no servidor: instalar dá 404; callback do GitHub não existe', async () => {
    expect(
      (await t.request('POST', `${base()}/jira/install`, { cookie: owner.cookie })).status,
    ).toBe(404);
    expect(await callback('github', { code: 'ok', state: await state() })).toBe(404);
  });

  it('conecta e mostra título, estado e autor do PR', async () => {
    expect(await callback('bitbucket', { code: 'ok', state: await state() })).toBe(
      `/w/${slug}/integrations?bitbucket=connected`,
    );
    expect(await preview('https://bitbucket.org/acme/api/pull-requests/1/diff')).toMatchObject({
      provider: 'bitbucket',
      ref: 'acme/api#1',
      available: true,
      title: 'PR 1',
      state: 'merged',
      person: 'Ana',
    });
    expect(await preview('https://bitbucket.org/acme/api/pull-requests/2')).toMatchObject({
      state: 'closed',
      stateLabel: 'Recusado',
    });
    // Repositório que a conta não enxerga.
    expect((await preview('https://bitbucket.org/acme/web/pull-requests/1')).available).toBe(false);
  });
});
