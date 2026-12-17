import { afterEach, describe, expect, it, vi } from 'vitest';
import { OAuthRevokedError } from '../integrations/oauth.js';
import { GitMovedError } from './git-host.js';
import { GitLabHost } from './gitlab-host.js';

type Handler = (body: Record<string, unknown> | null, url: URL) => Response;
const ok = (body: unknown) => Response.json(body);
const SITE = 'https://git.empresa.com/gitlab';
const P = '/projects/time%2Fdocs%2Fwiki';

function stub(routes: Record<string, Handler>) {
  const calls: { key: string; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    expect(input.startsWith(`${SITE}/api/v4/`)).toBe(true);
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer segredo');
    const url = new URL(input);
    const key = `${init.method} ${url.pathname.replace('/gitlab/api/v4', '')}`;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ key, body });
    return routes[key]?.(body, url) ?? Response.json({ message: '404 Not Found' }, { status: 404 });
  });
  return calls;
}

describe('repositórios do GitLab', () => {
  afterEach(() => vi.unstubAllGlobals());
  const host = new GitLabHost(SITE, async () => 'segredo');
  const repo = 'time/docs/wiki';
  const input = {
    branch: 'main',
    parent: 'c1',
    message: 'docs',
    changes: [
      { path: 'novo.md', content: 'oi', exists: false },
      { path: 'um.md', content: 'oi 2', exists: true },
      { path: 'velho.md', content: null, exists: true },
    ],
    reset: false,
  };
  const branch = (id: string) => ({
    [`GET ${P}/repository/branches/main`]: () => ok({ commit: { id } }),
  });

  it('projeto com subgrupos; distingue projeto, branch e repositório vazio', async () => {
    stub(branch('c1'));
    expect(await host.head(repo, 'main')).toBe('c1');
    stub({});
    await expect(host.head(repo, 'main')).rejects.toMatchObject({ code: 'repository_missing' });
    stub({ [`GET ${P}`]: () => ok({ empty_repo: false }) });
    await expect(host.head(repo, 'x/y')).rejects.toMatchObject({ code: 'branch_missing' });
    stub({ [`GET ${P}`]: () => ok({ empty_repo: true }) });
    await expect(host.head(repo, 'main')).rejects.toMatchObject({ code: 'empty_repository' });
  });

  it('lista a pasta inteira, página por página', async () => {
    stub({
      [`GET ${P}/repository/tree`]: (_body, url) => {
        if (url.searchParams.get('path') === 'nao-existe')
          return new Response('{}', { status: 404 });
        expect(url.searchParams.get('ref')).toBe('c1');
        const page = Number(url.searchParams.get('page'));
        return ok(
          page === 1
            ? Array.from({ length: 100 }, (_, i) => ({
                id: `s${i}`,
                path: `docs/${i}${i ? '.md' : ''}`,
                type: i ? 'blob' : 'tree',
              }))
            : [{ id: 'fim', path: 'docs/fim.md', type: 'blob' }],
        );
      },
    });
    const files = await host.files(repo, 'c1', 'docs');
    expect(files.size).toBe(100);
    expect(files.get('docs/fim.md')).toBe('fim');
    expect(files.has('docs/0')).toBe(false);
    expect((await host.files(repo, 'c1', 'nao-existe')).size).toBe(0);
  });

  it('um commit com criar, alterar e apagar', async () => {
    const calls = stub({
      ...branch('c1'),
      [`POST ${P}/repository/commits`]: () => ok({ web_url: `${SITE}/c2` }),
    });
    expect(await host.commit(repo, input)).toEqual({ url: `${SITE}/c2` });
    expect(calls.at(-1)!.body).toEqual({
      branch: 'main',
      commit_message: 'docs',
      actions: [
        { action: 'create', file_path: 'novo.md', content: 'oi' },
        { action: 'update', file_path: 'um.md', content: 'oi 2' },
        { action: 'delete', file_path: 'velho.md' },
      ],
    });
  });

  it('branch que andou pede para refazer; branch protegida é falta de permissão', async () => {
    stub(branch('c9'));
    await expect(host.commit(repo, input)).rejects.toBeInstanceOf(GitMovedError);
    stub({
      ...branch('c1'),
      [`POST ${P}/repository/commits`]: () =>
        Response.json({ message: 'You are not allowed to push into this branch' }, { status: 403 }),
    });
    await expect(host.commit(repo, input)).rejects.toMatchObject({
      code: 'no_permission',
      detail: '403: You are not allowed to push into this branch',
    });
  });

  it('merge request: refaz a branch, abre e depois atualiza o mesmo', async () => {
    let open: { iid: number }[] = [];
    const calls = stub({
      [`POST ${P}/repository/commits`]: () => ok({ web_url: '' }),
      [`GET ${P}/merge_requests`]: (_body, url) => {
        expect(url.searchParams.get('source_branch')).toBe('tramaki/x');
        return ok(open);
      },
      [`POST ${P}/merge_requests`]: () => ok({ web_url: `${SITE}/mr/7` }),
      [`PUT ${P}/merge_requests/7`]: () => ok({ web_url: `${SITE}/mr/7` }),
    });
    await host.commit(repo, { ...input, branch: 'tramaki/x', reset: true });
    expect(calls.map(({ key }) => key)).toEqual([`POST ${P}/repository/commits`]);
    expect(calls[0]!.body).toMatchObject({ start_sha: 'c1', force: true });
    const pull = { branch: 'tramaki/x', base: 'main', title: 't', body: 'b' };
    expect(await host.pull(repo, pull)).toEqual({ url: `${SITE}/mr/7` });
    open = [{ iid: 7 }];
    await host.pull(repo, pull);
    expect(calls.at(-1)).toEqual({
      key: `PUT ${P}/merge_requests/7`,
      body: { title: 't', description: 'b' },
    });
    await host.closePull(repo, 'tramaki/x', 'main');
    expect(calls.at(-1)!.body).toEqual({ state_event: 'close' });
  });

  it('acesso revogado pede para reconectar; GitLab fora do ar é para tentar de novo', async () => {
    const token = (error: Error) => new GitLabHost(SITE, () => Promise.reject(error));
    await expect(token(new OAuthRevokedError()).head(repo, 'main')).rejects.toMatchObject({
      code: 'not_connected',
    });
    await expect(token(new Error('503')).head(repo, 'main')).rejects.toMatchObject({
      code: 'unreachable',
    });
    stub({
      [`GET ${P}/repository/branches/main`]: () => new Response('{}', { status: 401 }),
    });
    await expect(host.head(repo, 'main')).rejects.toMatchObject({ code: 'not_connected' });
  });
});
