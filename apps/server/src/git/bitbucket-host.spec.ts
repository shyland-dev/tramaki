import { afterEach, describe, expect, it, vi } from 'vitest';
import { BitbucketHost } from './bitbucket-host.js';
import { GitMovedError } from './git-host.js';

type Handler = (init: RequestInit, url: URL) => Response;
const ok = (body: unknown, init?: ResponseInit) => Response.json(body, init);
const API = 'https://api.bitbucket.org/2.0';
const R = '/repositories/acme/docs';

function stub(routes: Record<string, Handler>) {
  const calls: { key: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    expect(input.startsWith(`${API}/`)).toBe(true);
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer segredo');
    const url = new URL(input);
    const key = `${init.method} ${url.pathname.replace('/2.0', '')}`;
    calls.push({ key, init });
    return (
      routes[key]?.(init, url) ??
      Response.json({ type: 'error', error: { message: 'Not found' } }, { status: 404 })
    );
  });
  return calls;
}

describe('repositórios do Bitbucket', () => {
  afterEach(() => vi.unstubAllGlobals());
  const host = new BitbucketHost(async () => 'segredo');
  const input = {
    branch: 'main',
    parent: 'c1',
    message: 'docs',
    changes: [
      { path: 'guia/um.md', content: 'olá\n', exists: false },
      { path: 'velho.md', content: null, exists: true },
    ],
    reset: false,
  };
  const committed: Handler = () =>
    new Response(null, { status: 201, headers: { location: `${API}${R}/commit/c2` } });

  it('lista os repositórios de cada workspace da conta, seguindo as páginas', async () => {
    stub({
      'GET /user/workspaces': () =>
        ok({ values: [{ workspace: { slug: 'acme' } }, { workspace: { slug: 'ana' } }] }),
      'GET /repositories/acme': (_init, url) =>
        url.searchParams.has('page')
          ? ok({ values: [{ full_name: 'acme/api', mainbranch: { name: 'dev' } }] })
          : ok({
              values: [{ full_name: 'acme/docs', mainbranch: null }],
              next: `${API}/repositories/acme?page=2`,
            }),
      'GET /repositories/ana': () => ok({ values: [], next: 'https://outro.com/x' }),
    });
    expect(await host.repositories()).toEqual([
      { name: 'acme/api', defaultBranch: 'dev' },
      { name: 'acme/docs', defaultBranch: 'main' },
    ]);
  });

  it('distingue repositório, branch e repositório vazio', async () => {
    stub({});
    await expect(host.head('acme/docs', 'main')).rejects.toMatchObject({
      code: 'repository_missing',
    });
    stub({ [`GET ${R}`]: () => ok({ mainbranch: { name: 'main' } }) });
    await expect(host.head('acme/docs', 'x/y')).rejects.toMatchObject({ code: 'branch_missing' });
    stub({ [`GET ${R}`]: () => ok({ mainbranch: null }) });
    await expect(host.head('acme/docs', 'main')).rejects.toMatchObject({
      code: 'empty_repository',
    });
  });

  it('lista a pasta com o tamanho dos arquivos; listagem que estoura é grande demais', async () => {
    stub({
      [`GET ${R}/src/c1/docs/`]: () =>
        ok({
          values: [
            { path: 'docs/x', type: 'commit_directory' },
            { path: 'docs/um.md', type: 'commit_file', size: 5 },
          ],
        }),
      [`GET ${R}/src/c1/`]: () => new Response('', { status: 555 }),
    });
    expect(await host.files('acme/docs', 'c1', 'docs')).toEqual(
      new Map([['docs/um.md', { size: 5 }]]),
    );
    expect(await host.files('acme/docs', 'c1', 'nao-existe')).toEqual(new Map());
    await expect(host.files('acme/docs', 'c1', '')).rejects.toMatchObject({ code: 'too_large' });
  });

  it('um commit com criação e exclusão, sobre o commit esperado', async () => {
    const calls = stub({ [`POST ${R}/src`]: committed });
    expect(await host.commit('acme/docs', input)).toEqual({
      url: 'https://bitbucket.org/acme/docs/commits/c2',
    });
    const form = calls[0]!.init.body as FormData;
    expect([...form.keys()]).toEqual(['message', 'branch', 'parents', '/guia/um.md', 'files']);
    expect(form.get('parents')).toBe('c1');
    expect(form.get('files')).toBe('/velho.md');
    expect(await (form.get('/guia/um.md') as File).text()).toBe('olá\n');
    stub({ [`POST ${R}/src`]: () => new Response('{}', { status: 409 }) });
    await expect(host.commit('acme/docs', input)).rejects.toBeInstanceOf(GitMovedError);
  });

  it('PR: refaz a branch, abre, atualiza e, se não aceitar, troca por outro', async () => {
    let open: { id: number }[] = [];
    let accepts = true;
    const pull = (id: number) =>
      ok({ links: { html: { href: `https://bitbucket.org/pr/${id}` } } });
    const calls = stub({
      [`DELETE ${R}/refs/branches/tramaki%2Fx`]: () => new Response(null, { status: 204 }),
      [`POST ${R}/src`]: committed,
      [`GET ${R}/pullrequests`]: (_init, url) => {
        expect(url.searchParams.get('q')).toBe(
          'source.branch.name="tramaki/x" AND destination.branch.name="main" AND state="OPEN"',
        );
        return ok({ values: open });
      },
      [`POST ${R}/pullrequests`]: () => pull(open.length ? 8 : 7),
      [`PUT ${R}/pullrequests/7`]: () => (accepts ? pull(7) : new Response('{}', { status: 400 })),
      [`POST ${R}/pullrequests/7/decline`]: () => ok({}),
    });
    await host.commit('acme/docs', { ...input, branch: 'tramaki/x', reset: true });
    expect(calls.map(({ key }) => key)).toEqual([
      `DELETE ${R}/refs/branches/tramaki%2Fx`,
      `POST ${R}/src`,
    ]);
    const text = { branch: 'tramaki/x', base: 'main', title: 't', body: 'b' };
    expect((await host.pull('acme/docs', text)).url).toBe('https://bitbucket.org/pr/7');
    open = [{ id: 7 }];
    expect((await host.pull('acme/docs', text)).url).toBe('https://bitbucket.org/pr/7');
    accepts = false;
    expect((await host.pull('acme/docs', text)).url).toBe('https://bitbucket.org/pr/8');
    await host.closePull('acme/docs', 'tramaki/x', 'main');
    expect(calls.at(-1)!.key).toBe(`POST ${R}/pullrequests/7/decline`);
  });
});
