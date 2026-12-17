import { randomUUID } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, schema, type Db } from '@tramaki/db';
import {
  can,
  type AuditAction,
  type CommentCreate,
  type CommentThread,
  type Role,
} from '@tramaki/shared';
import { recordAudit, type Actor, type DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { notifyComment } from '../notifications/notifications.js';

const { comment, commentThread, page, user } = schema;

/** Pessoa que comenta: agentes de IA não comentam (ADR 0036). */
interface Author {
  id: string;
  name: string;
}

/** Comentários das páginas (ADR 0036). A rota já conferiu que a pessoa vê o rascunho da página. */
@Injectable()
export class CommentsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(workspaceId: string, pageId: string, threadId?: string): Promise<CommentThread[]> {
    const threads = await this.db
      .select({
        id: commentThread.id,
        anchor: commentThread.anchor,
        resolvedAt: commentThread.resolvedAt,
        resolvedBy: commentThread.resolvedBy,
      })
      .from(commentThread)
      .innerJoin(page, eq(page.id, commentThread.pageId))
      .where(
        and(
          eq(commentThread.workspaceId, workspaceId),
          eq(commentThread.pageId, pageId),
          isNull(page.deletedAt),
          threadId ? eq(commentThread.id, threadId) : undefined,
        ),
      )
      .orderBy(asc(commentThread.createdAt), asc(commentThread.id));
    if (!threads.length) return [];
    const rows = await this.db
      .select({
        id: comment.id,
        threadId: comment.threadId,
        authorId: comment.authorId,
        authorName: comment.authorName,
        currentName: user.name,
        body: comment.body,
        createdAt: comment.createdAt,
      })
      .from(comment)
      .leftJoin(user, eq(user.id, comment.authorId))
      .where(
        inArray(
          comment.threadId,
          threads.map(({ id }) => id),
        ),
      )
      .orderBy(asc(comment.createdAt), asc(comment.id));
    return threads.map(({ id, anchor, resolvedAt, resolvedBy }) => ({
      id,
      anchor,
      resolved: resolvedAt ? { by: resolvedBy ?? '', at: resolvedAt.toISOString() } : null,
      comments: rows
        .filter((row) => row.threadId === id)
        .map((row) => ({
          id: row.id,
          author: { id: row.authorId, name: row.currentName ?? row.authorName },
          body: row.body,
          createdAt: row.createdAt.toISOString(),
        })),
    }));
  }

  async create(
    workspaceId: string,
    pageId: string,
    { body, anchor }: CommentCreate,
    author: Author,
  ): Promise<CommentThread> {
    const threadId = randomUUID();
    await this.db.transaction(async (tx) => {
      const title = await this.pageTitle(tx, workspaceId, pageId);
      await tx.insert(commentThread).values({ id: threadId, workspaceId, pageId, anchor });
      await this.write(tx, { workspaceId, pageId, threadId, title, body, author }, 'created');
    });
    return this.one(workspaceId, pageId, threadId);
  }

  /** Responder a uma conversa resolvida a reabre: a resposta não pode passar despercebida. */
  async reply(
    workspaceId: string,
    pageId: string,
    threadId: string,
    body: string,
    author: Author,
  ): Promise<CommentThread> {
    await this.db.transaction(async (tx) => {
      const title = await this.pageTitle(tx, workspaceId, pageId);
      await this.lock(tx, workspaceId, pageId, threadId);
      await tx
        .update(commentThread)
        .set({ resolvedAt: null, resolvedBy: null })
        .where(eq(commentThread.id, threadId));
      await this.write(tx, { workspaceId, pageId, threadId, title, body, author }, 'replied');
    });
    return this.one(workspaceId, pageId, threadId);
  }

  async setResolved(
    workspaceId: string,
    pageId: string,
    threadId: string,
    resolved: boolean,
    author: Author,
  ): Promise<CommentThread> {
    await this.db.transaction(async (tx) => {
      const title = await this.pageTitle(tx, workspaceId, pageId);
      const { resolvedAt } = await this.lock(tx, workspaceId, pageId, threadId);
      if ((resolvedAt !== null) === resolved) return;
      await tx
        .update(commentThread)
        .set(
          resolved
            ? { resolvedAt: new Date(), resolvedBy: author.name }
            : { resolvedAt: null, resolvedBy: null },
        )
        .where(eq(commentThread.id, threadId));
      await this.audit(tx, resolved ? 'comment.resolved' : 'comment.reopened', {
        workspaceId,
        pageId,
        title,
        author,
      });
    });
    return this.one(workspaceId, pageId, threadId);
  }

  /** Quem escreveu exclui; admins e dono excluem qualquer um. A conversa vazia some junto. */
  async remove(
    workspaceId: string,
    pageId: string,
    commentId: string,
    author: Author,
    role: Role,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const title = await this.pageTitle(tx, workspaceId, pageId);
      const [row] = await tx
        .select({ threadId: comment.threadId, authorId: comment.authorId })
        .from(comment)
        .innerJoin(commentThread, eq(commentThread.id, comment.threadId))
        .where(
          and(
            eq(comment.id, commentId),
            eq(comment.workspaceId, workspaceId),
            eq(commentThread.pageId, pageId),
          ),
        );
      if (!row) throw new NotFoundException('Comentário não encontrado');
      if (row.authorId !== author.id && !can(role, 'workspace:manage'))
        throw new ForbiddenException('Só quem escreveu ou um admin pode excluir o comentário');
      await this.lock(tx, workspaceId, pageId, row.threadId);
      await tx.delete(comment).where(eq(comment.id, commentId));
      const [left] = await tx
        .select({ id: comment.id })
        .from(comment)
        .where(eq(comment.threadId, row.threadId))
        .limit(1);
      if (!left) await tx.delete(commentThread).where(eq(commentThread.id, row.threadId));
      await this.audit(tx, 'comment.deleted', { workspaceId, pageId, title, author });
    });
  }

  private async write(
    tx: DbOrTx,
    input: {
      workspaceId: string;
      pageId: string;
      threadId: string;
      title: string;
      body: string;
      author: Author;
    },
    kind: 'created' | 'replied',
  ): Promise<void> {
    const { workspaceId, pageId, threadId, body, author } = input;
    const id = randomUUID();
    await tx.insert(comment).values({
      id,
      workspaceId,
      threadId,
      authorId: author.id,
      authorName: author.name,
      body,
    });
    await this.audit(tx, `comment.${kind}`, input);
    await notifyComment(tx, { workspaceId, pageId, threadId, commentId: id, body, author });
  }

  /** A auditoria não guarda o texto do comentário. */
  private audit(
    tx: DbOrTx,
    action: AuditAction,
    input: { workspaceId: string; pageId: string; title: string; author: Author },
  ): Promise<void> {
    const actor: Actor = { type: 'user', id: input.author.id, name: input.author.name };
    return recordAudit(tx, {
      workspaceId: input.workspaceId,
      actor,
      action,
      target: { type: 'page', id: input.pageId, label: input.title },
      pageId: input.pageId,
    });
  }

  private async pageTitle(tx: DbOrTx, workspaceId: string, pageId: string): Promise<string> {
    const [row] = await tx
      .select({ title: page.title })
      .from(page)
      .where(and(eq(page.workspaceId, workspaceId), eq(page.id, pageId), isNull(page.deletedAt)));
    if (!row) throw new NotFoundException('Página não encontrada');
    return row.title;
  }

  /** Trava a conversa: responder, resolver e excluir ao mesmo tempo não se atropelam. */
  private async lock(
    tx: DbOrTx,
    workspaceId: string,
    pageId: string,
    threadId: string,
  ): Promise<{ resolvedAt: Date | null }> {
    const [row] = await tx
      .select({ resolvedAt: commentThread.resolvedAt })
      .from(commentThread)
      .where(
        and(
          eq(commentThread.id, threadId),
          eq(commentThread.workspaceId, workspaceId),
          eq(commentThread.pageId, pageId),
        ),
      )
      .for('update');
    if (!row) throw new NotFoundException('Comentário não encontrado');
    return row;
  }

  private async one(workspaceId: string, pageId: string, threadId: string): Promise<CommentThread> {
    const [thread] = await this.list(workspaceId, pageId, threadId);
    if (!thread) throw new NotFoundException('Comentário não encontrado');
    return thread;
  }
}
