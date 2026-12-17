import {
  blobSha,
  GitError,
  GitMovedError,
  type GitBlob,
  type GitChange,
  type GitHost,
} from '../git/git-host.js';

interface Commit {
  parent: string | null;
  message: string;
  files: Map<string, string | Buffer>;
}

/** Repositório em memória com as regras do Git que o envio usa (branch, commit, PR). */
export class FakeGitHost implements GitHost {
  readonly commits = new Map<string, Commit>();
  readonly branches = new Map<string, string>();
  readonly pulls: { branch: string; base: string; title: string; body: string; open: boolean }[] =
    [];
  /** Erro da próxima chamada a `head`. */
  fail: GitError | null = null;
  /** Roda uma vez antes do próximo commit (ex.: alguém envia para a branch no meio). */
  beforeCommit: (() => void) | null = null;
  /** Como o Bitbucket: a listagem traz o tamanho no lugar do SHA dos arquivos. */
  hideShas = false;
  reads = 0;

  constructor(readonly name = 'acme/docs') {
    this.push('main', { 'README.md': '# Projeto\n' }, 'início');
  }

  /** Commit de fora do Tramaki. */
  push(branch: string, files: Record<string, string | null>, message = 'de fora'): string {
    const parent = this.branches.get(branch) ?? null;
    const changes = Object.entries(files).map(([path, content]) => ({
      path,
      content,
      exists: false,
    }));
    return this.write(branch, parent, message, changes);
  }

  merge(index = this.pulls.length - 1): void {
    const pull = this.pulls[index]!;
    pull.open = false;
    this.branches.set(pull.base, this.branches.get(pull.branch)!);
    this.branches.delete(pull.branch);
  }

  tree(branch = 'main'): Record<string, string> {
    return Object.fromEntries(
      [...this.commits.get(this.branches.get(branch)!)!.files].sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    ) as Record<string, string>;
  }

  log(branch = 'main'): string[] {
    const messages: string[] = [];
    for (let id: string | null = this.branches.get(branch) ?? null; id;) {
      const commit: Commit = this.commits.get(id)!;
      messages.push(commit.message);
      id = commit.parent;
    }
    return messages;
  }

  async repositories() {
    return [{ name: this.name, defaultBranch: 'main' }];
  }

  async head(repository: string, branch: string) {
    if (this.fail) throw this.fail;
    if (repository !== this.name) throw new GitError('repository_missing');
    const id = this.branches.get(branch);
    if (!id) throw new GitError('branch_missing');
    return id;
  }

  async files(_repository: string, commit: string, directory: string) {
    return new Map<string, GitBlob>(
      [...this.commits.get(commit)!.files]
        .filter(([path]) => !directory || path.startsWith(`${directory}/`))
        .map(([path, content]) => [
          path,
          this.hideShas ? { size: Buffer.byteLength(content) } : blobSha(content),
        ]),
    );
  }

  async read(_repository: string, commit: string, path: string) {
    this.reads++;
    const content = this.commits.get(commit)!.files.get(path);
    return content === undefined ? null : Buffer.from(content);
  }

  async commit(
    _repository: string,
    input: {
      branch: string;
      parent: string;
      message: string;
      changes: GitChange[];
      reset: boolean;
    },
  ) {
    this.beforeCommit?.();
    this.beforeCommit = null;
    if (!input.reset && this.branches.get(input.branch) !== input.parent) throw new GitMovedError();
    const before = this.commits.get(input.parent)!.files;
    for (const change of input.changes)
      if (before.has(change.path) !== change.exists)
        throw new Error(`exists errado em ${change.path}`);
    const id = this.write(input.branch, input.parent, input.message, input.changes);
    return { url: `https://git.test/${this.name}/commit/${id}` };
  }

  async pull(
    _repository: string,
    input: { branch: string; base: string; title: string; body: string },
  ) {
    const open = this.pulls.find((pull) => pull.open && pull.branch === input.branch);
    if (open) Object.assign(open, input);
    else this.pulls.push({ ...input, open: true });
    return { url: `https://git.test/${this.name}/pull/${this.pulls.length}` };
  }

  async closePull(_repository: string, branch: string) {
    for (const pull of this.pulls) if (pull.branch === branch) pull.open = false;
  }

  private write(
    branch: string,
    parent: string | null,
    message: string,
    changes: GitChange[],
  ): string {
    const files = new Map(parent ? this.commits.get(parent)!.files : []);
    for (const { path, content } of changes)
      if (content === null) files.delete(path);
      else files.set(path, content);
    const id = `c${this.commits.size + 1}`;
    this.commits.set(id, { parent, message, files });
    this.branches.set(branch, id);
    return id;
  }
}
