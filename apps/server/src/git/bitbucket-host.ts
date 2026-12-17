import type { GitRepositoryOption } from '@tramaki/shared';
import { GitError, GitMovedError, type GitBlob, type GitChange, type GitHost } from './git-host.js';
import { gitFetch, gitToken, refused } from './http.js';

const API = 'https://api.bitbucket.org/2.0';
/** Páginas de 100 itens por listagem. */
const MAX_PAGES = 100;
/** Níveis de pasta que a listagem desce de uma vez. */
const MAX_DEPTH = 30;

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** Repositórios do Bitbucket Cloud pela API 2.0. */
export class BitbucketHost implements GitHost {
  constructor(private readonly token: () => Promise<string>) {}

  async repositories(): Promise<GitRepositoryOption[]> {
    const workspaces = await this.all<{ workspace: { slug: string } }>(
      '/user/workspaces?pagelen=100',
    );
    const found: GitRepositoryOption[] = [];
    for (const { workspace } of workspaces) {
      // contributor: só onde a conta escreve.
      const query = new URLSearchParams({
        role: 'contributor',
        pagelen: '100',
        fields: 'next,values.full_name,values.mainbranch.name',
      });
      const repositories = await this.all<{
        full_name: string;
        mainbranch?: { name: string } | null;
      }>(`/repositories/${encodeURIComponent(workspace.slug)}?${query}`);
      for (const repo of repositories)
        found.push({ name: repo.full_name, defaultBranch: repo.mainbranch?.name ?? 'main' });
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  async head(repository: string, branch: string): Promise<string> {
    const response = await this.call('GET', this.branch(repository, branch));
    if (response.status === 404) {
      const found = await this.call('GET', `/repositories/${repository}`);
      if (!found.ok) throw new GitError('repository_missing');
      const { mainbranch } = (await found.json()) as { mainbranch?: unknown };
      throw new GitError(mainbranch ? 'branch_missing' : 'empty_repository');
    }
    return (await this.json<{ target: { hash: string } }>(response)).target.hash;
  }

  /** A listagem não traz o SHA dos arquivos, só o tamanho. */
  async files(
    repository: string,
    commit: string,
    directory: string,
  ): Promise<Map<string, GitBlob>> {
    const query = new URLSearchParams({
      pagelen: '100',
      max_depth: String(MAX_DEPTH),
      fields: 'next,values.path,values.type,values.size',
    });
    const root = directory ? `${encodePath(directory)}/` : '';
    const path = `/repositories/${repository}/src/${commit}/${root}?${query}`;
    try {
      const items = await this.all<{ path: string; type: string; size: number }>(path, true);
      return new Map(
        items
          .filter((item) => item.type === 'commit_file')
          .map((item) => [item.path, { size: item.size }]),
      );
    } catch (error) {
      // 555: a listagem demorou demais.
      if (error instanceof GitError && error.detail === '555') throw new GitError('too_large');
      throw error;
    }
  }

  async read(repository: string, commit: string, path: string): Promise<Buffer | null> {
    const response = await this.call(
      'GET',
      `/repositories/${repository}/src/${commit}/${encodePath(path)}`,
    );
    if (response.status === 404) return null;
    if (!response.ok) throw await refused(response);
    return Buffer.from(await response.arrayBuffer());
  }

  async commit(
    repository: string,
    input: {
      branch: string;
      parent: string;
      message: string;
      changes: GitChange[];
      reset: boolean;
    },
  ): Promise<{ url: string }> {
    if (input.reset) {
      // Não dá para mover uma branch pela API: a antiga sai e a nova nasce do commit de destino.
      const removed = await this.call('DELETE', this.branch(repository, input.branch));
      if (!removed.ok && removed.status !== 404) throw await refused(removed);
    }
    const form = new FormData();
    form.append('message', input.message);
    form.append('branch', input.branch);
    // Com o commit esperado, o Bitbucket recusa (409) se a branch andou.
    form.append('parents', input.parent);
    for (const { path, content } of input.changes)
      if (content === null) form.append('files', `/${path}`);
      else
        form.append(
          `/${path}`,
          new Blob([new Uint8Array(Buffer.from(content))]),
          path.split('/').at(-1),
        );
    const response = await this.call('POST', `/repositories/${repository}/src`, form);
    if (response.status === 409) throw new GitMovedError();
    if (!response.ok) throw await refused(response);
    const hash = response.headers.get('location')?.split('/').at(-1);
    return {
      url: hash
        ? `https://bitbucket.org/${repository}/commits/${hash}`
        : `https://bitbucket.org/${repository}/commits/branch/${encodePath(input.branch)}`,
    };
  }

  async pull(
    repository: string,
    input: { branch: string; base: string; title: string; body: string },
  ): Promise<{ url: string }> {
    const path = `/repositories/${repository}/pullrequests`;
    const body = {
      title: input.title,
      description: input.body,
      source: { branch: { name: input.branch } },
      destination: { branch: { name: input.base } },
      close_source_branch: true,
    };
    const open = await this.openPull(repository, input.branch, input.base);
    if (open) {
      const updated = await this.call('PUT', `${path}/${open.id}`, body);
      if (updated.ok) return this.link(updated);
      // O PR não aceitou a branch refeita: sai, e um novo entra no lugar.
      await this.json(await this.call('POST', `${path}/${open.id}/decline`));
    }
    return this.link(await this.call('POST', path, body));
  }

  async closePull(repository: string, branch: string, base: string): Promise<void> {
    const open = await this.openPull(repository, branch, base);
    if (!open) return;
    await this.json(
      await this.call('POST', `/repositories/${repository}/pullrequests/${open.id}/decline`),
    );
  }

  private async link(response: Response): Promise<{ url: string }> {
    const { links } = await this.json<{ links: { html: { href: string } } }>(response);
    return { url: links.html.href };
  }

  private async openPull(repository: string, branch: string, base: string) {
    const query = new URLSearchParams({
      q: `source.branch.name="${branch}" AND destination.branch.name="${base}" AND state="OPEN"`,
      fields: 'values.id',
    });
    const { values } = await this.json<{ values: { id: number }[] }>(
      await this.call('GET', `/repositories/${repository}/pullrequests?${query}`),
    );
    return values[0];
  }

  private branch(repository: string, name: string): string {
    return `/repositories/${repository}/refs/branches/${encodeURIComponent(name)}`;
  }

  /** Todas as páginas de uma listagem. `missing`: 404 vale como vazio. */
  private async all<T>(path: string, missing = false): Promise<T[]> {
    const found: T[] = [];
    let next: string | undefined = path;
    for (let page = 1; next; page++) {
      if (page > MAX_PAGES) throw new GitError('too_large');
      const response = await this.call('GET', next);
      if (missing && page === 1 && response.status === 404) return [];
      const body: { values: T[]; next?: string } = await this.json(response);
      found.push(...body.values);
      // O token só vai para a API do Bitbucket, mesmo que o `next` aponte para outro lugar.
      next = body.next?.startsWith(`${API}/`) ? body.next.slice(API.length) : undefined;
    }
    return found;
  }

  private async call(method: string, path: string, body?: FormData | object): Promise<Response> {
    const form = body instanceof FormData;
    return gitFetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await gitToken(this.token)}`,
        ...(body && !form && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: form ? body : JSON.stringify(body) }),
    });
  }

  private async json<T>(response: Response): Promise<T> {
    if (!response.ok) throw await refused(response);
    return (await response.json()) as T;
  }
}
