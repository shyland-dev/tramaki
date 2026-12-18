import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, inArray, isNull, schema, type Db } from '@tramaki/db';
import {
  GIT_PROVIDERS,
  type AuditAction,
  type GitProvider,
  type GitPublishing,
  type GitRepositoryOption,
  type GitTargetSettings,
  type GitTargetView,
} from '@tramaki/shared';
import { collectAttachments } from '@tramaki/shared/editor';
import { InstanceConfig } from '../admin/instance-config.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { recordAudit, type Actor } from '../audit/audit.js';
import { brandNameOf } from '../branding/branding.service.js';
import { DB } from '../db/db.token.js';
import { onWorkspaceAction, workspaceChanges } from '../events/workspace-events.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { OAuthTokens } from '../integrations/oauth-tokens.js';
import {
  gitFilePaths,
  gitFiles,
  gitMessage,
  gitPaths,
  isOurs,
  type PublishedDoc,
  type PublishedFile,
} from './git-files.js';
import {
  blobSha,
  GitError,
  GitMovedError,
  type GitBlob,
  type GitChange,
  type GitHost,
} from './git-host.js';

const {
  attachment,
  gitFile,
  gitTarget,
  page,
  productionHead,
  promotionRequest,
  revision,
  space,
  workspace,
} = schema;

type Target = typeof gitTarget.$inferSelect;

/** Arquivo que deveria estar no repositório. */
interface WantedFile {
  page: PublishedDoc;
  sha: string;
  size: number;
  /** A página em Markdown; senão, imagem ou anexo. */
  text: boolean;
  read: () => Promise<string | Buffer>;
}

/** O que muda o conjunto de arquivos no repositório. */
const PUBLISHING_ACTIONS = new Set<AuditAction>([
  'promotion.approved',
  'page.updated',
  'page.deleted',
  'page.restored',
  'space.updated',
  'space.deleted',
  'space.restored',
]);
/** Espera antes de enviar: várias aprovações seguidas viram um commit só. */
const SETTLE_MS = 2_000;
/** Novas tentativas quando o provedor não responde; depois, só na próxima publicação ou à mão. */
const RETRY_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
/** Vezes que refaz o commit quando alguém envia para a branch no meio. */
const MOVED_ATTEMPTS = 3;

/**
 * Envia o Publicado para o Git (ADR 0032). Não há fila de eventos: cada envio compara o que deveria
 * estar no repositório com o que está na branch e manda só a diferença, num commit. Por isso repetir
 * é seguro, e o que ficou para trás (server parado, Git fora) entra no próximo envio.
 */
@Injectable()
export class GitPublishService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(GitPublishService.name);
  /** Envio em andamento por destino, e quem pediu outro no meio dele. */
  private readonly running = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();
  private readonly settling = new Map<string, NodeJS.Timeout>();
  private readonly retries = new Map<string, { attempt: number; timer: NodeJS.Timeout }>();
  /** SHA do que já foi lido na branch, por destino, para provedor que não informa (só do último commit). */
  private readonly known = new Map<string, { commit: string; shas: Map<string, string> }>();
  private unsubscribe?: () => void;
  private stopped = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: InstanceConfig,
    private readonly integrations: IntegrationsService,
    private readonly tokens: OAuthTokens,
    private readonly attachments: AttachmentsService,
  ) {}

  onApplicationBootstrap(): void {
    this.unsubscribe = onWorkspaceAction((workspaceId, action) => {
      if (PUBLISHING_ACTIONS.has(action)) this.settle(workspaceId);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.unsubscribe?.();
    for (const timer of this.settling.values()) clearTimeout(timer);
    for (const { timer } of this.retries.values()) clearTimeout(timer);
    await Promise.all(this.running.values());
  }

  /** Na subida do server: envia o que foi publicado com ele parado. */
  async sweep(): Promise<void> {
    for (const { id } of await this.db.select({ id: gitTarget.id }).from(gitTarget))
      await this.sync(id);
  }

  async view(workspaceId: string): Promise<GitPublishing> {
    const rows = await this.db
      .select({
        target: gitTarget,
        spaceName: space.name,
        files: this.db.$count(
          gitFile,
          and(eq(gitFile.targetId, gitTarget.id), eq(gitFile.page, true)),
        ),
      })
      .from(gitTarget)
      .leftJoin(space, eq(space.id, gitTarget.spaceId))
      .where(and(eq(gitTarget.workspaceId, workspaceId), isNull(space.deletedAt)))
      .orderBy(space.name);
    const providers: GitPublishing['providers'] = [];
    for (const provider of GIT_PROVIDERS) {
      const connection = await this.integrations.connection(workspaceId, provider);
      if (connection && this.config.clients[provider])
        providers.push({ provider, account: connection.account });
    }
    const targets = rows.map(({ target, spaceName, files }): GitTargetView => ({
      provider: target.provider as GitProvider,
      repository: target.repository,
      branch: target.branch,
      directory: target.directory,
      layout: target.layout,
      mode: target.mode,
      includeRestricted: target.includeRestricted,
      spaceId: target.spaceId,
      spaceName,
      status: target.status,
      error: target.error as GitTargetView['error'],
      errorDetail: target.errorDetail,
      retrying: this.retries.has(target.id),
      lastSyncedAt: target.lastSyncedAt?.toISOString() ?? null,
      lastUrl: target.lastUrl,
      files,
    }));
    // O do workspace inteiro primeiro.
    targets.sort((a, b) => Number(Boolean(a.spaceId)) - Number(Boolean(b.spaceId)));
    return { providers, targets };
  }

  async repositories(workspaceId: string, provider: GitProvider): Promise<GitRepositoryOption[]> {
    return (await this.host(workspaceId, provider)).repositories();
  }

  /** Cria ou muda o destino do workspace (spaceId null) ou de um space, e já envia. */
  async configure(
    workspaceId: string,
    spaceId: string | null,
    settings: GitTargetSettings,
    actor: Actor,
  ): Promise<void> {
    const label = await this.label(workspaceId, spaceId);
    const current = await this.find(workspaceId, spaceId);
    const values = {
      ...settings,
      // Escolher o próprio space já é a confirmação.
      includeRestricted: spaceId === null && settings.includeRestricted,
      status: 'pending' as const,
      error: null,
      errorDetail: null,
    };
    const moved =
      current &&
      (current.provider !== settings.provider ||
        current.repository.toLowerCase() !== settings.repository.toLowerCase() ||
        current.branch !== settings.branch);
    const id = current?.id ?? randomUUID();
    await this.db.transaction(async (tx) => {
      if (current) {
        await tx
          .update(gitTarget)
          .set({ ...values, ...(moved && { lastSyncedAt: null, lastUrl: null }) })
          .where(eq(gitTarget.id, id));
        // Outro repositório ou branch: o antigo fica como está, e os registros dele não valem aqui.
        if (moved) await tx.delete(gitFile).where(eq(gitFile.targetId, id));
        // Um PR ainda aberto: o que enviamos não está na branch, então o SHA registrado não serve.
        else if (current.mode !== settings.mode)
          await tx.update(gitFile).set({ sha: '' }).where(eq(gitFile.targetId, id));
      } else {
        await tx
          .insert(gitTarget)
          .values({ id, workspaceId, spaceId, createdBy: actor.id, ...values });
      }
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'git.configured',
        target: { type: 'git', id, label },
        data: {
          provider: settings.provider,
          repository: settings.repository,
          branch: settings.branch,
          mode: settings.mode,
        },
      });
    });
    // O space passou a ter destino próprio (ou mudou): o do workspace tira as páginas dele.
    this.requestAll(workspaceId);
  }

  /** Desliga o destino. O que já está no repositório fica lá. */
  async remove(workspaceId: string, spaceId: string | null, actor: Actor): Promise<void> {
    const target = await this.require(workspaceId, spaceId);
    const label = await this.label(workspaceId, spaceId);
    this.clearRetry(target.id);
    this.known.delete(target.id);
    await this.db.transaction(async (tx) => {
      await tx.delete(gitTarget).where(eq(gitTarget.id, target.id));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'git.removed',
        target: { type: 'git', id: target.id, label },
        data: { provider: target.provider, repository: target.repository },
      });
    });
    this.requestAll(workspaceId);
  }

  /** "Enviar tudo agora". Responde logo; o andamento chega pelos avisos ao vivo. */
  async request(workspaceId: string, spaceId: string | null): Promise<void> {
    const target = await this.require(workspaceId, spaceId);
    await this.mark(target, { status: 'pending', error: null, errorDetail: null });
    void this.sync(target.id);
  }

  /** Espera os envios em andamento (testes). */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.all(this.running.values());
  }

  private settle(workspaceId: string): void {
    clearTimeout(this.settling.get(workspaceId));
    const timer = setTimeout(() => {
      this.settling.delete(workspaceId);
      this.requestAll(workspaceId);
    }, SETTLE_MS);
    this.settling.set(workspaceId, timer.unref());
  }

  private requestAll(workspaceId: string): void {
    void this.db
      .select({ id: gitTarget.id })
      .from(gitTarget)
      .where(eq(gitTarget.workspaceId, workspaceId))
      .then((rows) => Promise.all(rows.map(({ id }) => this.sync(id))))
      .catch((error: Error) => this.logger.warn(`falha ao ler os destinos: ${error.message}`));
  }

  /** Um envio por vez em cada destino; pedido no meio de um envio vira mais um no fim. */
  sync(targetId: string): Promise<void> {
    const current = this.running.get(targetId);
    if (current) {
      this.again.add(targetId);
      return current;
    }
    const run = (async () => {
      do {
        this.again.delete(targetId);
        await this.attempt(targetId);
      } while (this.again.has(targetId) && !this.stopped);
    })().finally(() => this.running.delete(targetId));
    this.running.set(targetId, run);
    return run;
  }

  private async attempt(targetId: string): Promise<void> {
    if (this.stopped) return;
    let target: Target | undefined;
    try {
      [target] = await this.db.select().from(gitTarget).where(eq(gitTarget.id, targetId)).limit(1);
      if (!target) return;
      const url = await this.push(target);
      this.clearRetry(targetId);
      await this.mark(target, {
        status: 'ok',
        error: null,
        errorDetail: null,
        lastSyncedAt: new Date(),
        ...(url && { lastUrl: url }),
      });
    } catch (error) {
      if (!target) {
        this.logger.warn(`falha ao ler o destino ${targetId}: ${(error as Error).message}`);
        return;
      }
      const known = error instanceof GitError ? error : null;
      if (!known) this.logger.warn(`falha ao enviar o destino ${targetId}: ${String(error)}`);
      const code = known?.code ?? 'unreachable';
      if (code === 'unreachable') this.scheduleRetry(targetId);
      else this.clearRetry(targetId);
      await this.mark(target, {
        status: 'error',
        error: code,
        errorDetail: known?.detail ?? null,
      }).catch(() => undefined);
    }
  }

  /** Deixa o repositório igual ao Publicado. Devolve o link do commit ou PR, ou null sem mudança. */
  private async push(target: Target): Promise<string | null> {
    const host = await this.host(target.workspaceId, target.provider as GitProvider);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.pushOnce(target, host);
      } catch (error) {
        if (!(error instanceof GitMovedError)) throw error;
        if (attempt === MOVED_ATTEMPTS) throw new GitError('unreachable');
      }
    }
  }

  private async pushOnce(target: Target, host: GitHost): Promise<string | null> {
    const { repository, branch, directory } = target;
    const pages = await this.published(target);
    const parents = await this.parents(target.workspaceId);
    const paths = gitPaths(
      pages,
      { directory, layout: target.layout, bySpace: target.spaceId === null },
      parents,
    );
    const files = gitFilePaths(pages, paths, await this.files(target.workspaceId, pages));
    const wanted = new Map<string, WantedFile>();
    for (const [path, { page: doc, content }] of gitFiles(pages, paths, files))
      wanted.set(path, {
        page: doc,
        sha: blobSha(content),
        size: Buffer.byteLength(content),
        text: true,
        read: async () => content,
      });
    for (const [path, { page: doc, file }] of files)
      wanted.set(path, {
        page: doc,
        sha: file.blobSha,
        size: file.size,
        text: false,
        read: async () => {
          const data = await this.attachments.read(file.id);
          if (!data) throw new Error(`anexo ${file.id} sumiu durante o envio`);
          return data;
        },
      });
    const sent = await this.db.select().from(gitFile).where(eq(gitFile.targetId, target.id));
    const tracked = new Map(sent.map((row) => [row.path, row.sha]));
    const binary = new Set(sent.filter((row) => !row.page).map((row) => row.path));

    const base = await host.head(repository, branch);
    const existing = await host.files(repository, base, directory);
    const inside = (path: string) => !directory || path.startsWith(`${directory}/`);
    const shas = this.readShas(target.id, base);
    /** O arquivo da branch já tem este conteúdo? */
    const same = async (path: string, blob: GitBlob, { sha, size }: WantedFile) => {
      if (typeof blob === 'string') return blob === sha;
      if (blob.size !== size) return false;
      // Sem SHA na listagem: o último envio direto com o mesmo tamanho vale, sem baixar o arquivo.
      if (target.mode === 'commit' && tracked.get(path) === sha) return true;
      if (!shas.has(path)) shas.set(path, blobSha((await host.read(repository, base, path)) ?? ''));
      return shas.get(path) === sha;
    };
    /** É nosso? Lê o conteúdo só quando o SHA não basta para decidir. */
    const ours = async (path: string, blob: GitBlob | undefined) => {
      if (typeof blob === 'string' && blob === tracked.get(path)) return true;
      // Imagem ou anexo não leva a marca: vale o registro de que fomos nós que enviamos.
      if (binary.has(path)) return true;
      const content = await host.read(repository, base, path);
      return content !== null && isOurs(content.toString());
    };

    const changes: GitChange[] = [];
    const changed = new Set<PublishedDoc>();
    const conflicts: string[] = [];
    for (const [path, file] of wanted) {
      const blob = existing.get(path);
      if (blob === undefined) changes.push({ path, content: await file.read(), exists: false });
      else if (await same(path, blob, file)) continue;
      else if (await ours(path, blob))
        changes.push({ path, content: await file.read(), exists: true });
      else {
        conflicts.push(path);
        continue;
      }
      changed.add(file.page);
    }
    if (conflicts.length) throw new GitError('conflict', conflicts.slice(0, 5).join(', '));

    // O que o Tramaki enviou antes e não deveria mais estar lá.
    const gone: string[] = [];
    let removed = 0;
    for (const path of tracked.keys()) {
      if (wanted.has(path)) continue;
      const present = inside(path)
        ? existing.has(path)
        : (await host.read(repository, base, path)) !== null;
      if (present && (await ours(path, existing.get(path)))) {
        changes.push({ path, content: null, exists: true });
        removed++;
      } else gone.push(path);
    }

    // Uma branch de PR por destino, refeita a cada envio: sempre o destino atual mais um commit.
    const pullBranch = `tramaki/${target.id.slice(0, 8)}`;
    let url: string | null = null;
    if (changes.length) {
      const { title, body } = gitMessage([...changed], removed, await brandNameOf(this.db));
      const pulls = target.mode === 'pull';
      const commit = await host.commit(repository, {
        branch: pulls ? pullBranch : branch,
        parent: base,
        message: `${title}\n\n${body}\n`,
        changes,
        reset: pulls,
      });
      url = pulls
        ? (await host.pull(repository, { branch: pullBranch, base: branch, title, body })).url
        : commit.url;
    } else if (target.mode === 'pull') await host.closePull(repository, pullBranch, branch);

    // Com PR, o que sai continua registrado até o merge: só então some da branch de destino.
    const keep = target.mode === 'pull' ? sent.filter(({ path }) => !gone.includes(path)) : [];
    const rows = new Map([
      ...keep.map(({ path, sha, page }) => [path, { sha, page }] as const),
      ...[...wanted].map(([path, { sha, text }]) => [path, { sha, page: text }] as const),
    ]);
    await this.db.transaction(async (tx) => {
      // O destino pode ter sido removido ou apontado para outro lugar durante o envio.
      const [still] = await tx
        .select({ repository: gitTarget.repository, branch: gitTarget.branch })
        .from(gitTarget)
        .where(eq(gitTarget.id, target.id))
        .for('update');
      if (!still || still.repository !== repository || still.branch !== branch) return;
      await tx.delete(gitFile).where(eq(gitFile.targetId, target.id));
      if (rows.size)
        await tx.insert(gitFile).values(
          [...rows].map(([path, { sha, page: isPage }]) => ({
            targetId: target.id,
            workspaceId: target.workspaceId,
            path,
            sha,
            page: isPage,
          })),
        );
      if (changes.length)
        await recordAudit(tx, {
          workspaceId: target.workspaceId,
          actor: { type: 'system', id: null, name: 'Tramaki' },
          action: 'git.pushed',
          target: {
            type: 'git',
            id: target.id,
            label: await this.label(target.workspaceId, target.spaceId),
          },
          data: { provider: target.provider, repository, branch, files: changes.length, url },
        });
    });
    return url;
  }

  private readShas(targetId: string, commit: string): Map<string, string> {
    let entry = this.known.get(targetId);
    if (entry?.commit !== commit) {
      entry = { commit, shas: new Map() };
      this.known.set(targetId, entry);
    }
    return entry.shas;
  }

  /** Páginas publicadas que vão para este destino. */
  private async published(target: Target): Promise<PublishedDoc[]> {
    const rows = await this.db
      .select({
        id: page.id,
        parentId: page.parentId,
        spaceId: space.id,
        spaceSlug: space.slug,
        restricted: space.restricted,
        ownTarget: gitTarget.id,
        title: page.title,
        slug: page.slug,
        content: revision.contentJson,
        number: revision.number,
        requestedBy: promotionRequest.requestedByName,
        approvedBy: promotionRequest.decidedByName,
      })
      .from(productionHead)
      .innerJoin(page, eq(page.id, productionHead.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .innerJoin(revision, eq(revision.id, productionHead.revisionId))
      .innerJoin(promotionRequest, eq(promotionRequest.id, productionHead.promotionId))
      .leftJoin(gitTarget, eq(gitTarget.spaceId, space.id))
      .where(
        and(
          eq(productionHead.workspaceId, target.workspaceId),
          isNull(page.deletedAt),
          isNull(space.deletedAt),
          target.spaceId ? eq(space.id, target.spaceId) : undefined,
        ),
      )
      .orderBy(space.slug, page.position, page.title);
    return rows
      .filter(
        (row) =>
          target.spaceId !== null ||
          (!row.ownTarget && (!row.restricted || target.includeRestricted)),
      )
      .map((row) => ({ ...row, content: row.content as PublishedDoc['content'] }));
  }

  /**
   * Imagens e anexos citados nas páginas. O que foi enviado num space restrito só vai junto das páginas do
   * próprio space: colado em outro, quem lê o repositório veria o que não vê no Tramaki.
   */
  private async files(
    workspaceId: string,
    pages: readonly PublishedDoc[],
  ): Promise<Map<string, PublishedFile>> {
    const spaces = new Map<string, Set<string>>();
    for (const doc of pages)
      for (const id of collectAttachments(doc.content).keys())
        spaces.set(id, (spaces.get(id) ?? new Set()).add(doc.spaceId));
    if (!spaces.size) return new Map();
    const rows = await this.db
      .select({
        id: attachment.id,
        name: attachment.name,
        size: attachment.size,
        blobSha: attachment.blobSha,
        spaceId: space.id,
        restricted: space.restricted,
      })
      .from(attachment)
      .innerJoin(page, eq(page.id, attachment.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .where(
        and(eq(attachment.workspaceId, workspaceId), inArray(attachment.id, [...spaces.keys()])),
      );
    return new Map(
      rows
        .filter(
          (row) => !row.restricted || [...spaces.get(row.id)!].every((id) => id === row.spaceId),
        )
        .map((row) => [row.id, row]),
    );
  }

  private async parents(workspaceId: string): Promise<Map<string, string | null>> {
    const rows = await this.db
      .select({ id: page.id, parentId: page.parentId })
      .from(page)
      .where(eq(page.workspaceId, workspaceId));
    return new Map(rows.map((row) => [row.id, row.parentId]));
  }

  private async host(workspaceId: string, provider: GitProvider): Promise<GitHost> {
    const connection = await this.integrations.connection(workspaceId, provider);
    if (!connection) throw new GitError('not_connected');
    const { clients } = this.config;
    if (provider === 'github') {
      if (!clients.github) throw new GitError('not_connected');
      return clients.github.git(connection.externalId);
    }
    const client = clients[provider];
    if (!client) throw new GitError('not_connected');
    return client.git(() => this.tokens.require(workspaceId, provider, client));
  }

  private async find(workspaceId: string, spaceId: string | null): Promise<Target | undefined> {
    const [row] = await this.db
      .select()
      .from(gitTarget)
      .where(
        and(
          eq(gitTarget.workspaceId, workspaceId),
          spaceId ? eq(gitTarget.spaceId, spaceId) : isNull(gitTarget.spaceId),
        ),
      )
      .limit(1);
    return row;
  }

  private async require(workspaceId: string, spaceId: string | null): Promise<Target> {
    const target = await this.find(workspaceId, spaceId);
    if (!target) throw new NotFoundException('Destino não encontrado');
    return target;
  }

  /** Nome do que é enviado: o space ou o workspace. 404 se o space não é deste workspace. */
  private async label(workspaceId: string, spaceId: string | null): Promise<string> {
    const [row] = spaceId
      ? await this.db
          .select({ name: space.name })
          .from(space)
          .where(and(eq(space.workspaceId, workspaceId), eq(space.id, spaceId)))
          .limit(1)
      : await this.db
          .select({ name: workspace.name })
          .from(workspace)
          .where(eq(workspace.id, workspaceId))
          .limit(1);
    if (!row) throw new NotFoundException('Space não encontrado');
    return row.name;
  }

  private async mark(target: Target, values: Partial<Target>): Promise<void> {
    await this.db.update(gitTarget).set(values).where(eq(gitTarget.id, target.id));
    workspaceChanges.publish(target.workspaceId, 'workspace');
  }

  private scheduleRetry(targetId: string): void {
    const attempt = this.retries.get(targetId)?.attempt ?? 0;
    this.clearRetry(targetId);
    const delay = RETRY_MS[attempt];
    if (delay === undefined || this.stopped) return;
    const timer = setTimeout(() => void this.sync(targetId), delay);
    this.retries.set(targetId, { attempt: attempt + 1, timer: timer.unref() });
  }

  private clearRetry(targetId: string): void {
    clearTimeout(this.retries.get(targetId)?.timer);
    this.retries.delete(targetId);
  }
}
