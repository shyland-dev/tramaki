import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type {
  AttachmentInfo,
  GitPublishing,
  GitTargetSettings,
  PromotionRequest,
} from '@tramaki/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { GitHubApp } from '../integrations/github-app.js';
import { FakeGitHost } from '../testing/git.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { PNG } from '../testing/png.js';
import { blobSha, GitError } from './git-host.js';
import { GitPublishService } from './git-publish.service.js';

const suffix = () => randomBytes(4).toString('hex');
const paragraph = (...content: unknown[]) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content }],
});
const words = (text: string) => ({ type: 'text', text });

describe.skipIf(!hasDatabase)('envio do Publicado para o Git (integração, ADR 0032)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let editor: Person;
  let workspaceId: string;
  let base: string;
  let git: FakeGitHost;
  /** Um repositório por conexão: o envio atrasado de um teste não cai no do seguinte. */
  const hosts = new Map<string, FakeGitHost>();
  let connection: string;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const request = (method: string, path: string, body?: unknown, person = owner) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, ...(body ? { body } : {}) });

  async function newSpace(name: string) {
    return (await json<{ id: string }>(await request('POST', '/spaces', { name }))).id;
  }

  async function newPage(spaceId: string, title: string, parentId: string | null = null) {
    return (
      await json<{ id: string }>(
        await request('POST', `/spaces/${spaceId}/pages`, { title, parentId }),
      )
    ).id;
  }

  async function publish(pageId: string, content: unknown) {
    const { revision } = await json<{ revision: { id: string } | null }>(
      await request('GET', `/pages/${pageId}/staging`),
    );
    const saved = await request(
      'POST',
      `/pages/${pageId}/revisions`,
      { content, baseRevisionId: revision?.id ?? null },
      editor,
    );
    expect(saved.status).toBe(201);
    const { id } = await json<PromotionRequest>(
      await request('POST', `/pages/${pageId}/promotions`, {}, editor),
    );
    expect((await request('POST', `/promotions/${id}/approve`, {})).status).toBe(200);
  }

  const settings = (extra: Partial<GitTargetSettings> = {}): GitTargetSettings => ({
    provider: 'github',
    repository: 'acme/docs',
    branch: 'main',
    directory: '',
    layout: 'directories',
    mode: 'commit',
    includeRestricted: false,
    ...extra,
  });

  /** Configura e espera o envio. */
  async function configure(scope: string, extra: Partial<GitTargetSettings> = {}) {
    const response = await request('PUT', `/git/targets/${scope}`, settings(extra));
    expect(response.status).toBe(200);
    return settled();
  }

  async function sync(scope = 'workspace') {
    expect((await request('POST', `/git/targets/${scope}/sync`)).status).toBe(202);
    return settled();
  }

  async function settled(): Promise<GitPublishing> {
    for (let i = 0; i < 100; i++) {
      await t.app.get(GitPublishService).idle();
      const view = await json<GitPublishing>(await request('GET', '/git'));
      if (view.targets.every((target) => target.status !== 'pending')) return view;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('envio não terminou');
  }

  const strip = (tree: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(tree).map(([path, content]) => [
        path,
        content.replace(/\n+<!-- tramaki:[\w-]+ -->\n$/, ''),
      ]),
    );

  beforeAll(async () => {
    const github = {
      installUrl: () => '',
      verifyInstallation: async () => null,
      installationToken: async () => 'token',
      details: async () => null,
      git: (installationId) => hosts.get(installationId)!,
    } satisfies GitHubApp;
    t = await createTestApp({ githubApp: github });
    owner = await t.signUp('Dona');
    editor = await t.signUp('Edu @torvalds');
  });
  afterAll(() => t?.close());

  // Workspace e repositório novos a cada teste.
  beforeEach(async () => {
    git = new FakeGitHost();
    connection = suffix();
    hosts.set(connection, git);
    workspaceId = (
      await json<{ id: string }>(
        await t.request('POST', '/api/auth/organization/create', {
          cookie: owner.cookie,
          body: { name: 'Docs', slug: `ws-${suffix()}` },
        }),
      )
    ).id;
    base = `/api/workspaces/${workspaceId}`;
    await t.db.insert(schema.member).values({
      id: suffix(),
      workspaceId,
      userId: editor.userId,
      role: 'editor',
    });
    await t.db.insert(schema.workspaceIntegration).values({
      workspaceId,
      provider: 'github',
      externalId: connection,
      account: 'acme',
    });
  });

  it('workspace inteiro: spaces e subpáginas viram diretórios, com links relativos', async () => {
    const guide = await newSpace('Guia');
    const install = await newPage(guide, 'Instalação');
    const linux = await newPage(guide, 'Linux', install);
    const draft = await newPage(guide, 'Segredo');
    const under = await newPage(guide, 'Filha', draft);
    await publish(
      install,
      paragraph(
        words('Veja '),
        { type: 'pageLink', attrs: { pageId: linux, label: 'Linux' } },
        words(' e '),
        { type: 'pageLink', attrs: { pageId: draft, label: 'Segredo' } },
      ),
    );
    await publish(linux, paragraph(words('Volte para [[Instalação]]')));
    await publish(under, paragraph(words('oi')));

    const view = await configure('workspace');
    expect(strip(git.tree())).toEqual({
      'README.md': '# Projeto\n',
      'guia/instalacao/README.md': '# Instalação\n\nVeja [Linux](linux/README.md) e Segredo',
      'guia/instalacao/linux/README.md': '# Linux\n\nVolte para [Instalação](../README.md)',
      // A mãe é só rascunho: o nome dela não aparece no repositório.
      'guia/filha/README.md': '# Filha\n\noi',
    });
    expect(view.targets[0]).toMatchObject({ status: 'ok', files: 3, spaceId: null, error: null });
    expect(view.targets[0]!.lastUrl).toContain('/commit/');
    const [message] = git.log();
    expect(message).toContain('docs: publica 3 páginas');
    expect(message).toContain('- Linux (revisão 1, pedida por Edu torvalds e aprovada por Dona)');
  });

  it('repetir não gera commit; aprovar envia sozinho; excluir tira o arquivo', async () => {
    const guide = await newSpace('Guia');
    const first = await newPage(guide, 'Um');
    await publish(first, paragraph(words('um')));
    await configure('workspace', { layout: 'files', directory: 'docs' });
    expect(Object.keys(git.tree())).toEqual(['docs/guia/um.md', 'README.md']);
    const commits = git.log().length;
    await sync();
    expect(git.log()).toHaveLength(commits);

    const second = await newPage(guide, 'Dois', first);
    await publish(second, paragraph(words('dois')));
    await expect.poll(() => git.log().length, { timeout: 8_000 }).toBe(commits + 1);
    expect(git.log()[0]).toContain('docs: publica "Dois"');
    expect(Object.keys(git.tree())).toContain('docs/guia/um/dois.md');

    await request('DELETE', `/pages/${first}`);
    await sync();
    expect(Object.keys(git.tree())).toEqual(['README.md']);
    expect(git.log()[0]).toContain('docs: remove 2 páginas');
  }, 20_000);

  it('não toca em arquivo que não é do Tramaki, e o erro diz qual', async () => {
    git.push('main', { 'guia/um/README.md': 'escrito por outra pessoa' });
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    await publish(page, paragraph(words('um')));
    const view = await configure('workspace');
    expect(view.targets[0]).toMatchObject({
      status: 'error',
      error: 'conflict',
      errorDetail: 'guia/um/README.md',
      retrying: false,
    });
    expect(git.tree()['guia/um/README.md']).toBe('escrito por outra pessoa');

    // Em outra pasta, funciona; e um arquivo nosso trocado por outro não é apagado.
    await configure('workspace', { directory: 'wiki' });
    expect(Object.keys(git.tree())).toContain('wiki/guia/um/README.md');
    git.push('main', { 'wiki/guia/um/README.md': 'agora é meu' });
    await request('DELETE', `/pages/${page}`);
    expect((await sync()).targets[0]!.status).toBe('ok');
    expect(git.tree()['wiki/guia/um/README.md']).toBe('agora é meu');
  });

  it('mudar a pasta ou o formato move os arquivos; trocar de repositório deixa os antigos', async () => {
    const guide = await newSpace('Guia');
    await publish(await newPage(guide, 'Um'), paragraph(words('um')));
    await configure('workspace', { directory: 'a' });
    await configure('workspace', { directory: 'b', layout: 'files' });
    expect(Object.keys(git.tree())).toEqual(['b/guia/um.md', 'README.md']);

    const old = git;
    git = new FakeGitHost('acme/novo');
    hosts.set(connection, git);
    await configure('workspace', { repository: 'acme/novo' });
    expect(Object.keys(git.tree())).toContain('guia/um/README.md');
    expect(Object.keys(old.tree())).toContain('b/guia/um.md');
  });

  it('com PR: uma branch só, atualizada até o merge; sem mudança, o PR fecha', async () => {
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    await publish(page, paragraph(words('um')));
    const view = await configure('workspace', { mode: 'pull' });
    expect(view.targets[0]!.lastUrl).toContain('/pull/1');
    expect(Object.keys(git.tree())).toEqual(['README.md']);

    await publish(page, paragraph(words('dois')));
    await sync();
    expect(git.pulls).toHaveLength(1);
    const { branch } = git.pulls[0]!;
    expect(git.tree(branch)['guia/um/README.md']).toContain('dois');

    git.merge();
    await sync();
    expect(git.pulls).toHaveLength(1);

    // Exclusão: fica num PR; enquanto não entra, o próximo envio continua sabendo do arquivo.
    await request('DELETE', `/pages/${page}`);
    await sync();
    await sync();
    expect(git.pulls).toHaveLength(2);
    expect(Object.keys(git.tree(git.pulls[1]!.branch))).toEqual(['README.md']);
    git.push('main', { 'guia/um/README.md': null });
    await sync();
    expect(git.pulls[1]!.open).toBe(false);
  });

  it('destino do space vale mais que o do workspace, e space restrito só vai com confirmação', async () => {
    const guide = await newSpace('Guia');
    const secret = await newSpace('Diretoria');
    await publish(await newPage(guide, 'Um'), paragraph(words('um')));
    await publish(await newPage(secret, 'Salários'), paragraph(words('xi')));
    await request('PUT', `/spaces/${secret}/access`, { restricted: true, userIds: [] });

    await configure('workspace');
    expect(Object.keys(git.tree())).toEqual(['guia/um/README.md', 'README.md']);
    await configure('workspace', { includeRestricted: true });
    expect(Object.keys(git.tree())).toContain('diretoria/salarios/README.md');

    // Na raiz da pasta, sem o diretório do space: o repositório (ou a pasta) é só dele.
    const view = await configure(guide, { directory: 'so-guia' });
    await sync();
    expect(view.targets.map((target) => target.spaceName)).toEqual([null, 'Guia']);
    expect(Object.keys(git.tree())).toEqual([
      'diretoria/salarios/README.md',
      'README.md',
      'so-guia/um/README.md',
    ]);

    // Desligado o do space, as páginas voltam para o do workspace; as enviadas ficam onde estão.
    expect((await request('DELETE', `/git/targets/${guide}`)).status).toBe(200);
    await settled();
    expect(Object.keys(git.tree())).toContain('guia/um/README.md');
    expect(Object.keys(git.tree())).toContain('so-guia/um/README.md');
  });

  it('commit de outra pessoa no meio do envio não se perde', async () => {
    const guide = await newSpace('Guia');
    await publish(await newPage(guide, 'Um'), paragraph(words('um')));
    git.beforeCommit = () => git.push('main', { 'codigo.ts': 'x' });
    await configure('workspace');
    expect(Object.keys(git.tree())).toEqual(['codigo.ts', 'guia/um/README.md', 'README.md']);
  });

  it('provedor que não informa o SHA compara pelo conteúdo', async () => {
    git.hideShas = true;
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    await publish(page, paragraph(words('um')));
    await configure('workspace');
    const commits = git.log().length;
    await sync();
    expect(git.log()).toHaveLength(commits);
    await publish(page, paragraph(words('dois')));
    await sync();
    expect(git.tree()['guia/um/README.md']).toContain('dois');
  });

  it('sem SHA, mudança do mesmo tamanho entra, por commit e por PR, sem baixar tudo de novo', async () => {
    git.hideShas = true;
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    await publish(page, paragraph(words('aaa')));
    await configure('workspace');
    await publish(page, paragraph(words('bbb')));
    await sync();
    expect(git.tree()['guia/um/README.md']).toContain('bbb');
    git.reads = 0;
    await sync();
    expect(git.reads).toBe(0);

    await configure('workspace', { mode: 'pull' });
    await publish(page, paragraph(words('ccc')));
    await sync();
    const pull = git.pulls.at(-1)!;
    expect(pull.open).toBe(true);
    expect(git.tree(pull.branch)['guia/um/README.md']).toContain('ccc');
    // O PR ainda não entrou: sincronizar de novo não o fecha, e trocar para commit direto envia.
    await sync();
    expect(pull.open).toBe(true);
    await configure('workspace', { mode: 'commit' });
    expect(git.tree()['guia/um/README.md']).toContain('ccc');
  });

  it('imagens e anexos vão junto, com nome próprio, e saem com a página', async () => {
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    const upload = async (name: string, data: Buffer) =>
      json<AttachmentInfo>(
        await fetch(`${t.url}${base}/pages/${page}/attachments?name=${encodeURIComponent(name)}`, {
          method: 'POST',
          headers: {
            cookie: editor.cookie,
            origin: t.url,
            'content-type': 'application/octet-stream',
          },
          body: new Uint8Array(data),
        }),
      );
    const image = await upload('tela (1).png', PNG);
    const readme = await upload('README.md', Buffer.from('anexo'));
    await publish(page, {
      type: 'doc',
      content: [
        { type: 'image', attrs: { attachmentId: image.id, alt: 'Tela' } },
        { type: 'attachment', attrs: { attachmentId: readme.id, name: readme.name } },
      ],
    });
    const view = await configure('workspace');
    const tree = git.tree();
    expect(tree['guia/um/README.md']).toContain(
      '![Tela](tela%20%281%29.png)\n\n[README.md](README-2.md)',
    );
    expect(blobSha(tree['guia/um/tela (1).png']!)).toBe(blobSha(PNG));
    expect(tree['guia/um/README-2.md']).toEqual(Buffer.from('anexo'));
    expect(view.targets[0]!.files).toBe(1);

    const commits = git.log().length;
    git.hideShas = true;
    await sync();
    expect(git.log()).toHaveLength(commits);

    await publish(page, paragraph(words('sem imagem')));
    await sync();
    expect(Object.keys(git.tree()).filter((path) => path.startsWith('guia/'))).toEqual([
      'guia/um/README.md',
    ]);
  });

  it('Git fora do ar: a publicação vale, o erro aparece e o próximo envio resolve', async () => {
    const guide = await newSpace('Guia');
    const page = await newPage(guide, 'Um');
    git.fail = new GitError('unreachable', '503');
    await configure('workspace');
    await publish(page, paragraph(words('um')));
    const view = await sync();
    expect(view.targets[0]).toMatchObject({
      status: 'error',
      error: 'unreachable',
      retrying: true,
    });
    const [head] = await t.db
      .select()
      .from(schema.productionHead)
      .where(eq(schema.productionHead.pageId, page));
    expect(head).toBeDefined();
    git.fail = null;
    expect((await sync()).targets[0]).toMatchObject({ status: 'ok', retrying: false });
    expect(Object.keys(git.tree())).toContain('guia/um/README.md');
  });

  it('só quem gerencia o workspace configura, e só spaces dele', async () => {
    expect((await request('GET', '/git', undefined, editor)).status).toBe(403);
    expect((await request('GET', '/git/repositories/github', undefined, editor)).status).toBe(403);
    expect((await request('PUT', '/git/targets/workspace', settings(), editor)).status).toBe(403);
    expect((await request('PUT', '/git/targets/nao-existe', settings())).status).toBe(404);
    expect((await request('POST', '/git/targets/workspace/sync')).status).toBe(404);
    expect(await json(await request('GET', '/git/repositories/github'))).toEqual([
      { name: 'acme/docs', defaultBranch: 'main' },
    ]);
    for (const bad of [
      { directory: '../fora' },
      { directory: '.github/workflows' },
      { branch: 'a..b' },
      { repository: 'so-um-nome' },
      { repository: '../../user' },
    ])
      expect((await request('PUT', '/git/targets/workspace', settings(bad))).status).toBe(400);
  });
});
