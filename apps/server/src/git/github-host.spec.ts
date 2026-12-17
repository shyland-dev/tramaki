import { afterEach, describe, expect, it, vi } from 'vitest';
import { blobSha, GitMovedError } from './git-host.js';
import { GitHubHost } from './github-host.js';

type Handler = (body: Record<string, unknown> | null, url: URL) => Response;
const ok = (body: unknown) => Response.json(body);

/** Responde por "MÉTODO /caminho" e guarda os pedidos. */
function stub(routes: Record<string, Handler>) {
  const calls: { key: string; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe('https://api.github.com');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer segredo');
    const key = `${init.method} ${url.pathname}`;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ key, body });
    const handler = routes[key];
    return handler
      ? handler(body, url)
      : Response.json({ message: `sem rota ${key}` }, { status: 404 });
  });
  return calls;
}

describe('repositórios do GitHub', () => {
  afterEach(() => vi.unstubAllGlobals());
  const host = new GitHubHost(async () => 'segredo');
  const change = { path: 'guia/um.md', content: 'oi', exists: false };

  it('o SHA local é o do git', () => {
    // `printf 'oi\n' | git hash-object --stdin`
    expect(blobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  });

  it('distingue repositório, branch e repositório vazio', async () => {
    stub({});
    await expect(host.head('a/b', 'main')).rejects.toMatchObject({ code: 'repository_missing' });
    stub({ 'GET /repos/a/b': () => ok({}) });
    await expect(host.head('a/b', 'x/y')).rejects.toMatchObject({ code: 'branch_missing' });
    stub({ 'GET /repos/a/b/git/ref/heads/main': () => Response.json({}, { status: 409 }) });
    await expect(host.head('a/b', 'main')).rejects.toMatchObject({ code: 'empty_repository' });
  });

  it('lista só a pasta, com o caminho completo', async () => {
    stub({
      'GET /repos/a/b/git/trees/c1%3Adocs%2Fwiki': () =>
        ok({
          truncated: false,
          tree: [
            { path: 'um.md', type: 'blob', sha: 's1' },
            { path: 'x', type: 'tree', sha: 's2' },
          ],
        }),
    });
    expect(await host.files('a/b', 'c1', 'docs/wiki')).toEqual(
      new Map([['docs/wiki/um.md', 's1']]),
    );
    expect(await host.files('a/b', 'c1', 'nao-existe')).toEqual(new Map());
  });

  it('um commit com criação e exclusão, sem forçar a branch', async () => {
    const calls = stub({
      'GET /repos/a/b/git/commits/c1': () => ok({ tree: { sha: 't1' } }),
      'POST /repos/a/b/git/trees': () => ok({ sha: 't2' }),
      'POST /repos/a/b/git/commits': () => ok({ sha: 'c2', html_url: 'https://github.com/c2' }),
      'PATCH /repos/a/b/git/refs/heads/main': () => ok({}),
    });
    const result = await host.commit('a/b', {
      branch: 'main',
      parent: 'c1',
      message: 'docs',
      changes: [change, { path: 'velho.md', content: null, exists: true }],
      reset: false,
    });
    expect(result.url).toBe('https://github.com/c2');
    expect(calls[1]!.body).toEqual({
      base_tree: 't1',
      tree: [
        { path: 'guia/um.md', mode: '100644', type: 'blob', content: 'oi' },
        { path: 'velho.md', mode: '100644', type: 'blob', sha: null },
      ],
    });
    expect(calls[3]!.body).toEqual({ sha: 'c2', force: false });
  });

  it('branch que andou pede para refazer; branch protegida é falta de permissão', async () => {
    const routes = (message: string): Record<string, Handler> => ({
      'GET /repos/a/b/git/commits/c1': () => ok({ tree: { sha: 't1' } }),
      'POST /repos/a/b/git/trees': () => ok({ sha: 't2' }),
      'POST /repos/a/b/git/commits': () => ok({ sha: 'c2', html_url: '' }),
      'PATCH /repos/a/b/git/refs/heads/main': () => Response.json({ message }, { status: 422 }),
    });
    const commit = () =>
      host.commit('a/b', {
        branch: 'main',
        parent: 'c1',
        message: 'docs',
        changes: [change],
        reset: false,
      });
    stub(routes('Update is not a fast forward'));
    await expect(commit()).rejects.toBeInstanceOf(GitMovedError);
    stub(routes('Changes must be made through a pull request.'));
    await expect(commit()).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('PR: cria a branch, abre e depois atualiza o mesmo', async () => {
    let open: { number: number }[] = [];
    const calls = stub({
      'GET /repos/a/b/git/commits/c1': () => ok({ tree: { sha: 't1' } }),
      'POST /repos/a/b/git/trees': () => ok({ sha: 't2' }),
      'POST /repos/a/b/git/commits': () => ok({ sha: 'c2', html_url: '' }),
      'PATCH /repos/a/b/git/refs/heads/tramaki/x': () =>
        Response.json({ message: 'Reference does not exist' }, { status: 422 }),
      'POST /repos/a/b/git/refs': () => ok({}),
      'GET /repos/a/b/pulls': (_body, url) => {
        expect(url.searchParams.get('head')).toBe('a:tramaki/x');
        return ok(open);
      },
      'POST /repos/a/b/pulls': () => ok({ html_url: 'https://github.com/pull/7' }),
      'PATCH /repos/a/b/pulls/7': () => ok({ html_url: 'https://github.com/pull/7' }),
    });
    await host.commit('a/b', {
      branch: 'tramaki/x',
      parent: 'c1',
      message: 'docs',
      changes: [change],
      reset: true,
    });
    expect(calls.at(-1)).toEqual({
      key: 'POST /repos/a/b/git/refs',
      body: { ref: 'refs/heads/tramaki/x', sha: 'c2' },
    });
    const pull = { branch: 'tramaki/x', base: 'main', title: 't', body: 'b' };
    expect(await host.pull('a/b', pull)).toEqual({ url: 'https://github.com/pull/7' });
    open = [{ number: 7 }];
    await host.pull('a/b', pull);
    expect(calls.at(-1)!.key).toBe('PATCH /repos/a/b/pulls/7');
    await host.closePull('a/b', 'tramaki/x', 'main');
    expect(calls.at(-1)!.body).toEqual({ state: 'closed' });
  });

  it('limite de uso e queda são para tentar de novo; app sem escrita é permissão', async () => {
    stub({
      'GET /repos/a/b/git/ref/heads/main': () =>
        new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
    });
    await expect(host.head('a/b', 'main')).rejects.toMatchObject({ code: 'unreachable' });
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('sem rede')));
    await expect(host.head('a/b', 'main')).rejects.toMatchObject({ code: 'unreachable' });
    stub({
      'GET /repos/a/b/git/commits/c1': () => ok({ tree: { sha: 't1' } }),
      'POST /repos/a/b/git/trees': () =>
        Response.json({ message: 'Resource not accessible by integration' }, { status: 403 }),
    });
    await expect(
      host.commit('a/b', {
        branch: 'main',
        parent: 'c1',
        message: 'docs',
        changes: [change],
        reset: false,
      }),
    ).rejects.toMatchObject({
      code: 'no_permission',
      detail: '403: Resource not accessible by integration',
    });
  });
});
