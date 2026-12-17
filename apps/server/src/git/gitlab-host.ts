import type { GitRepositoryOption } from '@tramaki/shared';
import { GitError, GitMovedError, type GitBlob, type GitChange, type GitHost } from './git-host.js';
import { gitFetch, gitToken, refused } from './http.js';

const MAX_PROJECT_PAGES = 10;
/** 100 arquivos por página: acima disso, a pasta é grande demais para comparar. */
const MAX_TREE_PAGES = 100;
/** Papel Developer: o menor que envia commits. */
const CAN_PUSH = 30;

/** Repositórios do GitLab (gitlab.com ou próprio) pela API v4. O PR aqui é o merge request. */
export class GitLabHost implements GitHost {
  constructor(
    /** Endereço do GitLab, sem barra no fim. */
    private readonly site: string,
    private readonly token: () => Promise<string>,
  ) {}

  async repositories(): Promise<GitRepositoryOption[]> {
    const found: GitRepositoryOption[] = [];
    for (let page = 1; page <= MAX_PROJECT_PAGES; page++) {
      const query = new URLSearchParams({
        membership: 'true',
        archived: 'false',
        simple: 'true',
        min_access_level: String(CAN_PUSH),
        per_page: '100',
        page: String(page),
      });
      const projects = await this.json<
        { path_with_namespace: string; default_branch: string | null }[]
      >(await this.call('GET', `/projects?${query}`));
      for (const project of projects)
        found.push({
          name: project.path_with_namespace,
          defaultBranch: project.default_branch ?? 'main',
        });
      if (projects.length < 100) break;
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  async head(repository: string, branch: string): Promise<string> {
    const response = await this.call(
      'GET',
      `${project(repository)}/repository/branches/${encodeURIComponent(branch)}`,
    );
    if (response.status === 404) {
      const found = await this.call('GET', project(repository));
      if (!found.ok) throw new GitError('repository_missing');
      const { empty_repo: empty } = (await found.json()) as { empty_repo?: boolean };
      throw new GitError(empty ? 'empty_repository' : 'branch_missing');
    }
    return (await this.json<{ commit: { id: string } }>(response)).commit.id;
  }

  async files(
    repository: string,
    commit: string,
    directory: string,
  ): Promise<Map<string, GitBlob>> {
    const found = new Map<string, GitBlob>();
    for (let page = 1; ; page++) {
      if (page > MAX_TREE_PAGES) throw new GitError('too_large');
      const query = new URLSearchParams({
        ref: commit,
        recursive: 'true',
        per_page: '100',
        page: String(page),
        ...(directory && { path: directory }),
      });
      const response = await this.call('GET', `${project(repository)}/repository/tree?${query}`);
      if (response.status === 404 && directory) return new Map();
      const items = await this.json<{ id: string; path: string; type: string }[]>(response);
      for (const item of items) if (item.type === 'blob') found.set(item.path, item.id);
      if (items.length < 100) return found;
    }
  }

  async read(repository: string, commit: string, path: string): Promise<Buffer | null> {
    const response = await this.call(
      'GET',
      `${project(repository)}/repository/files/${encodeURIComponent(path)}/raw?ref=${commit}`,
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
    // A API não recebe o commit esperado: conferimos a branch logo antes. Se alguém enviar neste
    // instante, o commit entra em cima do dele, sem apagar o histórico.
    const moved = async () =>
      !input.reset && (await this.head(repository, input.branch)) !== input.parent;
    if (await moved()) throw new GitMovedError();
    const response = await this.call('POST', `${project(repository)}/repository/commits`, {
      branch: input.branch,
      commit_message: input.message,
      actions: input.changes.map(({ path, content, exists }) => ({
        action: content === null ? 'delete' : exists ? 'update' : 'create',
        file_path: path,
        ...(typeof content === 'string' && { content }),
        ...(Buffer.isBuffer(content) && {
          content: content.toString('base64'),
          encoding: 'base64',
        }),
      })),
      // Refaz a branch do merge request a partir do destino, exista ela ou não.
      ...(input.reset && { start_sha: input.parent, force: true }),
    });
    if (!response.ok) {
      const error = await refused(response);
      if (response.status === 400 && (await moved())) throw new GitMovedError();
      throw error;
    }
    return { url: ((await response.json()) as { web_url: string }).web_url };
  }

  async pull(
    repository: string,
    input: { branch: string; base: string; title: string; body: string },
  ): Promise<{ url: string }> {
    const path = `${project(repository)}/merge_requests`;
    const text = { title: input.title, description: input.body };
    const open = await this.openRequest(repository, input.branch, input.base);
    const response = open
      ? await this.call('PUT', `${path}/${open.iid}`, text)
      : await this.call('POST', path, {
          ...text,
          source_branch: input.branch,
          target_branch: input.base,
          remove_source_branch: true,
        });
    return { url: (await this.json<{ web_url: string }>(response)).web_url };
  }

  async closePull(repository: string, branch: string, base: string): Promise<void> {
    const open = await this.openRequest(repository, branch, base);
    if (!open) return;
    await this.json(
      await this.call('PUT', `${project(repository)}/merge_requests/${open.iid}`, {
        state_event: 'close',
      }),
    );
  }

  private async openRequest(repository: string, branch: string, base: string) {
    const query = new URLSearchParams({
      state: 'opened',
      source_branch: branch,
      target_branch: base,
    });
    const [open] = await this.json<{ iid: number }[]>(
      await this.call('GET', `${project(repository)}/merge_requests?${query}`),
    );
    return open;
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    return gitFetch(`${this.site}/api/v4${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await gitToken(this.token)}`,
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

/** O projeto na URL: o caminho inteiro (com subgrupos) num segmento só. */
const project = (repository: string) => `/projects/${encodeURIComponent(repository)}`;
