import { randomBytes } from 'node:crypto';
import { and, eq, schema } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import type { Jira } from './jira.js';
import { OAuthRevokedError } from './oauth.js';

/**
 * Jira falso: o code "ok" liga o site acme.atlassian.net. O refresh token gira a cada uso
 * (como na Atlassian) e o "revogado" é recusado.
 */
function fakeJira() {
  const state = { refreshes: 0, current: 'refresh-1' };
  const jira: Jira = {
    authorizeUrl: (value) => `https://auth.atlassian.com/authorize?state=${value}`,
    connect: async (code) =>
      code === 'ok'
        ? { externalId: 'cloud-1', account: 'acme.atlassian.net', refreshToken: 'refresh-1' }
        : null,
    refresh: async (token) => {
      if (token !== state.current) throw new OAuthRevokedError();
      state.refreshes++;
      state.current = `refresh-${state.refreshes + 1}`;
      return {
        accessToken: `access-${state.refreshes}`,
        refreshToken: state.current,
        expiresIn: 3600,
      };
    },
    details: async (token, cloudId, ref) =>
      token.startsWith('access-') && cloudId === 'cloud-1' && ref.key !== 'SEC-1'
        ? {
            title: `Resumo de ${ref.key}`,
            state: 'progress',
            stateLabel: 'Em andamento',
            person: 'Ana',
          }
        : null,
  };
  return { jira, state };
}

describe.skipIf(!hasDatabase)('integração com o Jira (ADR 0019)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  let slug: string;
  const fake = fakeJira();

  beforeAll(async () => {
    t = await createTestApp({ jira: fake.jira });
    owner = await t.signUp('Dona');
    slug = `jira-${randomBytes(4).toString('hex')}`;
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
  });
  afterAll(() => t?.close());

  const base = () => `/api/workspaces/${workspaceId}/integrations`;
  const callback = async (query: Record<string, string>) => {
    const response = await fetch(
      `${t.url}/api/integrations/jira/callback?${new URLSearchParams(query).toString()}`,
      { headers: { cookie: owner.cookie }, redirect: 'manual' },
    );
    expect(response.status).toBe(302);
    return response.headers.get('location');
  };
  const state = async () => {
    const response = await t.request('POST', `${base()}/jira/install`, { cookie: owner.cookie });
    const { url } = (await response.json()) as { url: string };
    return new URL(url).searchParams.get('state')!;
  };
  const preview = async (url: string) =>
    (await (
      await t.request('GET', `${base()}/preview?url=${encodeURIComponent(url)}`, {
        cookie: owner.cookie,
      })
    ).json()) as Record<string, unknown>;
  const storedSecret = async () => {
    const [row] = await t.db
      .select({ secret: schema.workspaceIntegration.secret })
      .from(schema.workspaceIntegration)
      .where(
        and(
          eq(schema.workspaceIntegration.workspaceId, workspaceId),
          eq(schema.workspaceIntegration.provider, 'jira'),
        ),
      );
    return row?.secret ?? null;
  };

  it('recusa quando a pessoa nega o consentimento ou o code não vale', async () => {
    expect(await callback({ error: 'access_denied', state: await state() })).toBe(
      `/w/${slug}/integrations?jira=denied`,
    );
    expect(await callback({ code: 'x', state: await state() })).toBe(
      `/w/${slug}/integrations?jira=failed`,
    );
    expect((await preview('https://acme.atlassian.net/browse/APP-1')).available).toBe(false);
  });

  it('conecta, guarda o refresh token criptografado e mostra o cartão', async () => {
    expect(await callback({ code: 'ok', state: await state() })).toBe(
      `/w/${slug}/integrations?jira=connected`,
    );
    const sealed = await storedSecret();
    expect(sealed).toBeTruthy();
    expect(sealed).not.toContain('refresh-1');

    expect(await preview('https://acme.atlassian.net/browse/APP-1?focus=1')).toMatchObject({
      provider: 'jira',
      ref: 'APP-1',
      url: 'https://acme.atlassian.net/browse/APP-1',
      available: true,
      title: 'Resumo de APP-1',
      state: 'progress',
      stateLabel: 'Em andamento',
      person: 'Ana',
    });
    // O refresh token girou: o guardado é outro, e o access token fica na memória.
    expect(await storedSecret()).not.toBe(sealed);
    await preview('https://acme.atlassian.net/browse/APP-2');
    expect(fake.state.refreshes).toBe(1);

    // Outro site do Jira e issue sem acesso: link simples.
    expect((await preview('https://outro.atlassian.net/browse/APP-1')).available).toBe(false);
    expect((await preview('https://acme.atlassian.net/browse/SEC-1')).available).toBe(false);
  });

  it('acesso revogado na Atlassian: cartões simples até reconectar', async () => {
    fake.state.current = 'revogado-no-jira';
    // Desconectar e reconectar limpa o cache; aqui forçamos a revogação com outra conexão.
    expect((await t.request('DELETE', `${base()}/jira`, { cookie: owner.cookie })).status).toBe(
      204,
    );
    expect(await callback({ code: 'ok', state: await state() })).toBe(
      `/w/${slug}/integrations?jira=connected`,
    );
    expect((await preview('https://acme.atlassian.net/browse/APP-3')).available).toBe(false);
  });
});
