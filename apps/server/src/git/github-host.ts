import type { GitRepositoryOption } from '@tramaki/shared';
import { GitError, GitMovedError, type GitBlob, type GitChange, type GitHost } from './git-host.js';
import { gitFetch, gitToken, refused } from './http.js';

const API = 'https://api.github.com';
const MAX_PAGES = 10;

/** Segmentos de um caminho na URL, mantendo as barras. */
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** Repositórios do GitHub pela API de dados do Git: um commit só, com quantos arquivos for. */
export class GitHubHost implements GitHost {
  constructor(private readonly token: () => Promise<string>) {}

  async repositories(): Promise<GitRepositoryOption[]> {
    const found: GitRepositoryOption[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { repositories } = await this.json<{
        repositories: { full_name: string; default_branch: string; archived: boolean }[];
      }>(await this.call('GET', `/installation/repositories?per_page=100&page=${page}`));
      for (const repo of repositories)
        if (!repo.archived)
          found.push({ name: repo.full_name, defaultBranch: repo.default_branch });
      if (repositories.length < 100) break;
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  async head(repository: string, branch: string): Promise<string> {
    const response = await this.call(
      'GET',
      `/repos/${repository}/git/ref/heads/${encodePath(branch)}`,
    );
    if (response.status === 409) throw new GitError('empty_repository');
    if (response.status === 404) {
      const repo = await this.call('GET', `/repos/${repository}`);
      throw new GitError(repo.ok ? 'branch_missing' : 'repository_missing');
    }
    return (await this.json<{ object: { sha: string } }>(response)).object.sha;
  }

  async files(
    repository: string,
    commit: string,
    directory: string,
  ): Promise<Map<string, GitBlob>> {
    const treeish = encodeURIComponent(directory ? `${commit}:${directory}` : commit);
    const response = await this.call(
      'GET',
      `/repos/${repository}/git/trees/${treeish}?recursive=1`,
    );
    if (response.status === 404 && directory) return new Map();
    const { tree, truncated } = await this.json<{
      tree: { path: string; type: string; sha: string }[];
      truncated: boolean;
    }>(response);
    if (truncated) throw new GitError('too_large');
    const prefix = directory ? `${directory}/` : '';
    return new Map(
      tree.filter((item) => item.type === 'blob').map((item) => [prefix + item.path, item.sha]),
    );
  }

  async read(repository: string, commit: string, path: string): Promise<Buffer | null> {
    const response = await this.call(
      'GET',
      `/repos/${repository}/contents/${encodePath(path)}?ref=${commit}`,
      undefined,
      'application/vnd.github.raw+json',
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
    const repo = `/repos/${repository}`;
    const parent = await this.json<{ tree: { sha: string } }>(
      await this.call('GET', `${repo}/git/commits/${input.parent}`),
    );
    const tree = await this.json<{ sha: string }>(
      await this.call('POST', `${repo}/git/trees`, {
        base_tree: parent.tree.sha,
        tree: await this.entries(repo, input.changes),
      }),
    );
    const commit = await this.json<{ sha: string; html_url: string }>(
      await this.call('POST', `${repo}/git/commits`, {
        message: input.message,
        tree: tree.sha,
        parents: [input.parent],
      }),
    );
    const ref = `heads/${encodePath(input.branch)}`;
    const moved = await this.call('PATCH', `${repo}/git/refs/${ref}`, {
      sha: commit.sha,
      force: input.reset,
    });
    if (moved.ok) return { url: commit.html_url };
    // Branch do PR que ainda não existe (ou foi apagada depois do merge).
    if (input.reset && (moved.status === 422 || moved.status === 404)) {
      await this.json(
        await this.call('POST', `${repo}/git/refs`, {
          ref: `refs/heads/${input.branch}`,
          sha: commit.sha,
        }),
      );
      return { url: commit.html_url };
    }
    const error = await refused(moved);
    if (moved.status === 422 && /fast.forward/i.test(error.detail ?? '')) throw new GitMovedError();
    throw error;
  }

  /** Texto vai junto da árvore; binário precisa virar um blob antes. Um por vez, pelo limite da API. */
  private async entries(repo: string, changes: GitChange[]) {
    const entries: object[] = [];
    for (const { path, content } of changes) {
      let value: object = { sha: null };
      if (typeof content === 'string') value = { content };
      else if (content) {
        const { sha } = await this.json<{ sha: string }>(
          await this.call('POST', `${repo}/git/blobs`, {
            content: content.toString('base64'),
            encoding: 'base64',
          }),
        );
        value = { sha };
      }
      entries.push({ path, mode: '100644', type: 'blob', ...value });
    }
    return entries;
  }

  async pull(
    repository: string,
    input: { branch: string; base: string; title: string; body: string },
  ): Promise<{ url: string }> {
    const { title, body } = input;
    const open = await this.openPull(repository, input.branch, input.base);
    const response = open
      ? await this.call('PATCH', `/repos/${repository}/pulls/${open.number}`, { title, body })
      : await this.call('POST', `/repos/${repository}/pulls`, {
          title,
          body,
          head: input.branch,
          base: input.base,
        });
    return { url: (await this.json<{ html_url: string }>(response)).html_url };
  }

  async closePull(repository: string, branch: string, base: string): Promise<void> {
    const open = await this.openPull(repository, branch, base);
    if (!open) return;
    await this.json(
      await this.call('PATCH', `/repos/${repository}/pulls/${open.number}`, { state: 'closed' }),
    );
  }

  private async openPull(repository: string, branch: string, base: string) {
    const query = new URLSearchParams({
      state: 'open',
      head: `${repository.split('/')[0]}:${branch}`,
      base,
    });
    const [open] = await this.json<{ number: number }[]>(
      await this.call('GET', `/repos/${repository}/pulls?${query}`),
    );
    return open;
  }

  private async call(
    method: string,
    path: string,
    body?: unknown,
    accept = 'application/vnd.github+json',
  ): Promise<Response> {
    return gitFetch(`${API}${path}`, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${await gitToken(this.token)}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Tramaki',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  }

  private async json<T>(response: Response): Promise<T> {
    if (!response.ok) throw await refused(response);
    return (await response.json()) as T;
  }
}
