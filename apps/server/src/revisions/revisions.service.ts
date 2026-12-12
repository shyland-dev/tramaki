import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, schema, sql, type Db } from '@tramaki/db';
import type { DocumentJson, Revision, RevisionOrigin, RevisionSummary } from '@tramaki/shared';
import { parseDocument, toMarkdown } from '@tramaki/shared/editor';
import { DB } from '../db/db.token.js';
import { WikiService } from '../pages/wiki.service.js';

const { revision, page, user } = schema;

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

  async create(input: {
    workspaceId: string;
    pageId: string;
    userId: string;
    origin: RevisionOrigin;
    content: unknown;
    baseRevisionId: string | null;
  }): Promise<Revision> {
    await this.wiki.getPage(input.workspaceId, input.pageId);
    let content: ReturnType<typeof parseDocument>;
    try {
      content = parseDocument(input.content);
    } catch {
      throw new BadRequestException('Documento inválido para o editor.');
    }
    const contentMd = toMarkdown(content);

    const id = await this.db.transaction(async (tx) => {
      // Trava a página: salvamentos simultâneos da mesma página entram em fila e o número não repete.
      await tx.execute(sql`select 1 from ${page} where ${page.id} = ${input.pageId} for update`);
      const [head] = await tx
        .select({ id: revision.id, number: revision.number })
        .from(revision)
        .where(eq(revision.pageId, input.pageId))
        .orderBy(desc(revision.number))
        .limit(1);
      if ((head?.id ?? null) !== input.baseRevisionId) {
        throw new ConflictException(
          'Outra pessoa salvou esta página enquanto você editava. Recarregue para ver a versão nova.',
        );
      }
      const newId = randomUUID();
      await tx.insert(revision).values({
        id: newId,
        workspaceId: input.workspaceId,
        pageId: input.pageId,
        number: (head?.number ?? 0) + 1,
        origin: input.origin,
        contentJson: content,
        contentMd,
        createdBy: input.userId,
      });
      return newId;
    });
    return (await this.get(input.workspaceId, input.pageId, id))!;
  }
}
