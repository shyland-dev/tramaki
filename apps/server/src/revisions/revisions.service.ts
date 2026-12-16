import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, schema, sql, type Db } from '@tramaki/db';
import {
  EMPTY_TEXT,
  blameStamp,
  carryBlame,
  diffMarkdown,
  type BlameView,
  type DocumentJson,
  type Revision,
  type RevisionDiff,
  type RevisionOrigin,
  type RevisionSummary,
  type SessionOpenError,
  type StaleRevisionError,
} from '@tramaki/shared';
import {
  collectMentions,
  collectPageLinks,
  documentText,
  parseDocument,
  toMarkdown,
  withMentionLabels,
  withPageLinkLabels,
} from '@tramaki/shared/editor';
import { recordAudit, type Actor, type DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { notifyMentions, spaceAudience } from '../notifications/notifications.js';
import { WikiService } from '../pages/wiki.service.js';
import { namedStamps, revisionBlame, stagingBlame } from './blame.js';

const { revision, page, pageLink, user, collabSession } = schema;

const summaryColumns = {
  id: revision.id,
  number: revision.number,
  origin: revision.origin,
  createdAt: revision.createdAt,
  authorId: user.id,
  authorName: user.name,
};

type SummaryRow = {
  id: string;
  number: number;
  origin: RevisionOrigin;
  createdAt: Date;
  authorId: string | null;
  authorName: string | null;
};

function toSummary(row: SummaryRow): RevisionSummary {
  return {
    id: row.id,
    number: row.number,
    origin: row.origin,
    createdAt: row.createdAt.toISOString(),
    author: row.authorId ? { id: row.authorId, name: row.authorName ?? '' } : null,
  };
}

function summaryOf({ id, number, origin, createdAt, author }: Revision): RevisionSummary {
  return { id, number, origin, createdAt, author };
}

/**
 * Revisões de Staging (append-only). Toda revisão nova é a próxima da página; quem salva informa a revisão
 * que abriu (`baseRevisionId`) e o server recusa se outra foi salva no meio (sem sobrescrever trabalho alheio).
 */
@Injectable()
export class RevisionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
  ) {}

  async list(workspaceId: string, pageId: string): Promise<RevisionSummary[]> {
    await this.wiki.getPage(workspaceId, pageId);
    const rows = await this.db
      .select(summaryColumns)
      .from(revision)
      .leftJoin(user, eq(user.id, revision.createdBy))
      .where(and(eq(revision.workspaceId, workspaceId), eq(revision.pageId, pageId)))
      .orderBy(desc(revision.number));
    return rows.map(toSummary);
  }

  /**
   * Diff do Markdown entre duas revisões da página. `fromId` null compara com a página vazia;
   * `toId` null usa a mais recente.
   */
  async diff(
    workspaceId: string,
    pageId: string,
    fromId: string | null,
    toId: string | null,
  ): Promise<RevisionDiff> {
    const to = await this.get(workspaceId, pageId, toId);
    if (!to) throw new NotFoundException('A página ainda não tem revisões');
    const from = fromId ? await this.get(workspaceId, pageId, fromId) : null;
    const lines = diffMarkdown(from?.contentMd ?? '', to.contentMd);
    return {
      from: from && summaryOf(from),
      to: summaryOf(to),
      lines,
      added: lines.filter((line) => line.type === 'added').length,
      removed: lines.filter((line) => line.type === 'removed').length,
    };
  }

  /** Revisão pelo id, ou a mais recente quando `revisionId` é null. */
  async get(
    workspaceId: string,
    pageId: string,
    revisionId: string | null,
  ): Promise<Revision | null> {
    await this.wiki.getPage(workspaceId, pageId);
    const [row] = await this.db
      .select({ ...summaryColumns, content: revision.contentJson, contentMd: revision.contentMd })
      .from(revision)
      .leftJoin(user, eq(user.id, revision.createdBy))
      .where(
        and(
          eq(revision.workspaceId, workspaceId),
          eq(revision.pageId, pageId),
          revisionId ? eq(revision.id, revisionId) : undefined,
        ),
      )
      .orderBy(desc(revision.number))
      .limit(1);
    if (!row) {
      if (revisionId) throw new NotFoundException('Revisão não encontrada');
      return null;
    }
    return { ...toSummary(row), content: row.content as DocumentJson, contentMd: row.contentMd };
  }

  /** Autoria do que está no Staging agora (ADR 0029). Null se a página ainda não tem conteúdo. */
  async stagingBlame(workspaceId: string, pageId: string): Promise<BlameView | null> {
    await this.wiki.getPage(workspaceId, pageId);
    const found = await stagingBlame(this.db, pageId);
    return (
      found && {
        content: found.content as DocumentJson,
        revisionNumber: found.revisionNumber,
        stamps: await namedStamps(this.db, found.blame.stamps),
        runs: found.blame.runs,
      }
    );
  }

  /** Autoria de uma revisão (ADR 0029): a da Produção, por exemplo. */
  async blame(workspaceId: string, pageId: string, revisionId: string): Promise<BlameView> {
    const found = (await this.get(workspaceId, pageId, revisionId))!;
    const { blame } = (await revisionBlame(this.db, pageId, found.number))!;
    return {
      content: found.content,
      revisionNumber: found.number,
      stamps: await namedStamps(this.db, blame.stamps),
      runs: blame.runs,
    };
  }

  /**
   * Refaz os links da página a partir de um documento (ex.: o rascunho salvo ao fechar a sessão ao
   * vivo), para os backlinks e o índice refletirem o Staging sem esperar uma revisão.
   */
  async syncLinks(workspaceId: string, pageId: string, content: unknown): Promise<void> {
    let parsed: ReturnType<typeof parseDocument>;
    try {
      parsed = parseDocument(content);
    } catch {
      return;
    }
    const targets = await this.linkTargets(workspaceId, parsed);
    await this.db.transaction((tx) => writeLinks(tx, workspaceId, pageId, targets));
  }

  /**
   * Páginas citadas pelo documento. Só valem páginas deste workspace (nunca vaza título de outro). O
   * rótulo vira o título atual; link para página excluída fica com o rótulo antigo (quebrado no editor).
   */
  private async linkTargets(workspaceId: string, doc: ReturnType<typeof parseDocument>) {
    const linkIds = collectPageLinks(doc);
    return linkIds.length
      ? this.db
          .select({ id: page.id, title: page.title, deletedAt: page.deletedAt })
          .from(page)
          .where(and(eq(page.workspaceId, workspaceId), inArray(page.id, linkIds)))
      : [];
  }

  async create(input: {
    workspaceId: string;
    pageId: string;
    /** Quem salva: vira o autor da revisão e o ator do evento de auditoria. */
    actor: Actor;
    origin: RevisionOrigin;
    content: unknown;
    baseRevisionId: string | null;
  }): Promise<Revision> {
    const current = await this.wiki.getPage(input.workspaceId, input.pageId);
    let parsed: ReturnType<typeof parseDocument>;
    try {
      parsed = parseDocument(input.content);
    } catch {
      throw new BadRequestException('Documento inválido para o editor.');
    }
    const targets = await this.linkTargets(input.workspaceId, parsed);
    const linked = withPageLinkLabels(
      parsed,
      new Map(targets.filter((t) => !t.deletedAt).map((t) => [t.id, t.title])),
    );
    // Menções ficam com o nome atual de quem vê o space.
    const content = collectMentions(linked).size
      ? withMentionLabels(
          linked,
          new Map((await spaceAudience(this.db, current.spaceId)).map((p) => [p.userId, p.name])),
        )
      : linked;
    const contentMd = toMarkdown(content);

    const id = await this.db.transaction(async (tx) => {
      // Trava a página: salvamentos simultâneos da mesma página entram em fila e o número não repete.
      await tx.execute(sql`select 1 from ${page} where ${page.id} = ${input.pageId} for update`);
      // Com sessão ao vivo aberta, a edição entra pela sessão (finalizar gera a revisão).
      if (input.origin !== 'session') {
        const [open] = await tx
          .select({ id: collabSession.id })
          .from(collabSession)
          .where(and(eq(collabSession.pageId, input.pageId), eq(collabSession.status, 'open')))
          .limit(1);
        if (open) {
          const body: SessionOpenError = {
            message: 'Esta página está numa sessão ao vivo. Entre na sessão para editar.',
            code: 'session_open',
            sessionId: open.id,
          };
          throw new ConflictException(body);
        }
      }
      const [head] = await tx
        .select({ ...summaryColumns, contentMd: revision.contentMd })
        .from(revision)
        .leftJoin(user, eq(user.id, revision.createdBy))
        .where(eq(revision.pageId, input.pageId))
        .orderBy(desc(revision.number))
        .limit(1);
      if ((head?.id ?? null) !== input.baseRevisionId) {
        // Só existe base velha se já há revisão; o cliente usa `latest` para mostrar quem salvou e o diff.
        const body: StaleRevisionError = {
          message: 'Esta página mudou enquanto você editava.',
          code: 'stale_revision',
          latest: toSummary(head!),
        };
        throw new ConflictException(body);
      }
      const newId = randomUUID();
      const number = (head?.number ?? 0) + 1;
      // Autoria (ADR 0029): o que não mudou continua de quem era; o resto é de quem salva agora.
      const before = await stagingBlame(tx, input.pageId);
      const stamp = blameStamp(input.actor, new Date());
      const blame = carryBlame(
        before ?? { text: EMPTY_TEXT, blame: { stamps: [], runs: [] } },
        documentText(content),
        () => stamp,
      );
      await tx.insert(revision).values({
        id: newId,
        workspaceId: input.workspaceId,
        pageId: input.pageId,
        number,
        origin: input.origin,
        contentJson: content,
        contentMd,
        blame,
        createdBy: input.actor.id,
      });
      await writeLinks(tx, input.workspaceId, input.pageId, targets);
      // Na mesma transação: não existe revisão sem o evento, nem evento sem a revisão.
      const lines = diffMarkdown(head?.contentMd ?? '', contentMd);
      await recordAudit(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        action: 'revision.created',
        target: { type: 'page', id: input.pageId, label: current.title },
        pageId: input.pageId,
        data: {
          revisionId: newId,
          number,
          origin: input.origin,
          previousRevisionId: head?.id ?? null,
          added: lines.filter((line) => line.type === 'added').length,
          removed: lines.filter((line) => line.type === 'removed').length,
        },
      });
      // As da sessão ao vivo são avisadas quando ela fecha, com o nome de quem editou.
      if (input.origin !== 'session')
        await notifyMentions(tx, {
          workspaceId: input.workspaceId,
          pageId: input.pageId,
          content,
          previousMd: head?.contentMd ?? '',
          // O agente de IA pode avisar a própria pessoa dona dele.
          authors: [
            { id: input.actor.type === 'user' ? input.actor.id : null, name: input.actor.name },
          ],
        });
      return newId;
    });
    return (await this.get(input.workspaceId, input.pageId, id))!;
  }
}

/** Links da página refeitos (inclui alvos excluídos, que voltam se restaurados; sem link para si mesma). */
async function writeLinks(
  tx: DbOrTx,
  workspaceId: string,
  pageId: string,
  targets: { id: string }[],
): Promise<void> {
  await tx.delete(pageLink).where(eq(pageLink.sourcePageId, pageId));
  const linked = targets.filter((target) => target.id !== pageId);
  if (linked.length)
    await tx
      .insert(pageLink)
      .values(
        linked.map((target) => ({ workspaceId, sourcePageId: pageId, targetPageId: target.id })),
      );
}
