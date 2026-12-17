import { randomBytes } from 'node:crypto';
import type { GitPublishing } from '@tramaki/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GitPublishService } from '../git/git-publish.service.js';
import { FakeGitHost } from '../testing/git.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { createGitLab, type GitLab } from './gitlab.js';
import { OAuthRevokedError } from './oauth.js';

describe('cliente do GitLab', () => {
  afterEach(() => vi.unstubAllGlobals());
  const env = {
    GITLAB_CLIENT_ID: 'id',
    GITLAB_CLIENT_SECRET: 'segredo',
    PUBLIC_URL: 'https://wiki.test',
  };

  it('usa o gitlab.com ou o endereço configurado; sem app, some', () => {
    expect(createGitLab({ PUBLIC_URL: env.PUBLIC_URL })).toBeNull();
    const url = new URL(createGitLab(env)!.authorizeUrl('s1'));
    expect(url.origin).toBe('https://gitlab.com');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'id',
      redirect_uri: 'https://wiki.test/api/integrations/gitlab/callback',
      response_type: 'code',
      scope: 'api',
      state: 's1',
    });
    const own = createGitLab({ ...env, GITLAB_URL: 'https://git.empresa.com/gitlab/' })!;
    expect(own.authorizeUrl('s')).toMatch(/^https:\/\/git\.empresa\.com\/gitlab\/oauth\/authorize/);
  });

  it('refresh recusado é revogação; servidor fora do ar não é', async () => {
    const gitlab = createGitLab(env)!;
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 400 }));
    await expect(gitlab.refresh('r')).rejects.toBeInstanceOf(OAuthRevokedError);
    vi.stubGlobal('fetch', async () => new Response('', { status: 502 }));
    await expect(gitlab.refresh('r')).rejects.not.toBeInstanceOf(OAuthRevokedError);
  });
});

describe.skipIf(!hasDatabase)('publicar no GitLab (integração, ADR 0032)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let base: string;
  let workspaceId: string;
  let slug: string;
  const host = new FakeGitHost('time/wiki');
  let token: () => Promise<string>;
  let current = 'r1';
  let revoked = false;
  const gitlab: GitLab = {
    authorizeUrl: (state) => `https://gitlab.com/oauth/authorize?state=${state}`,
    connect: async (code) =>
      code === 'ok' ? { externalId: '7', account: 'bot', refreshToken: 'r1' } : null,
    refresh: async (value) => {
      if (revoked || value !== current) throw new OAuthRevokedError();
      current = `${value}+`;
      return { accessToken: `acesso-${current}`, refreshToken: current, expiresIn: 0 };
    },
    git: (get) => {
      token = get;
      return host;
    },
  };

  beforeAll(async () => {
    t = await createTestApp({ gitlab });
    owner = await t.signUp('Dona');
    slug = `gl-${randomBytes(4).toString('hex')}`;
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
    base = `/api/workspaces/${workspaceId}`;
  });
  afterAll(() => t?.close());

  it('conecta por OAuth e lista os repositórios da conta', async () => {
    const install = await t.request('POST', `${base}/integrations/gitlab/install`, {
      cookie: owner.cookie,
    });
    const { url } = (await install.json()) as { url: string };
    const state = new URL(url).searchParams.get('state')!;
    const back = await fetch(
      `${t.url}/api/integrations/gitlab/callback?${new URLSearchParams({ code: 'ok', state })}`,
      { headers: { cookie: owner.cookie }, redirect: 'manual' },
    );
    expect(back.headers.get('location')).toBe(`/w/${slug}/integrations?gitlab=connected`);
    const view = (await (
      await t.request('GET', `${base}/git`, { cookie: owner.cookie })
    ).json()) as GitPublishing;
    expect(view.providers).toEqual([{ provider: 'gitlab', account: 'bot' }]);
    const repositories = await t.request('GET', `${base}/git/repositories/gitlab`, {
      cookie: owner.cookie,
    });
    expect(await repositories.json()).toEqual([{ name: 'time/wiki', defaultBranch: 'main' }]);
  });

  it('cada uso guarda o refresh token novo; revogado pede para reconectar', async () => {
    expect(await token()).toBe('acesso-r1+');
    expect(await token()).toBe('acesso-r1++');
    revoked = true;
    await expect(token()).rejects.toBeInstanceOf(OAuthRevokedError);
  });

  it('configura o destino no GitLab e envia', async () => {
    const saved = await t.request('PUT', `${base}/git/targets/workspace`, {
      cookie: owner.cookie,
      body: {
        provider: 'gitlab',
        repository: 'time/wiki',
        branch: 'main',
        directory: '',
        layout: 'directories',
        mode: 'commit',
      },
    });
    expect(saved.status).toBe(200);
    await vi.waitFor(async () => {
      await t.app.get(GitPublishService).idle();
      const view = (await (
        await t.request('GET', `${base}/git`, { cookie: owner.cookie })
      ).json()) as GitPublishing;
      expect(view.targets[0]).toMatchObject({ provider: 'gitlab', status: 'ok', error: null });
    });
  });
});
