import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, isNull, lte, schema, sql, type Db } from '@tramaki/db';
import { can, type PageReview, type PageReviewInput, type Role } from '@tramaki/shared';
import { recordAudit, userActor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { notifyReviewDue, spaceAudience } from '../notifications/notifications.js';
import { WikiService } from '../pages/wiki.service.js';

const { page, pageReview, space } = schema;

const CHECK_MS = 60 * 60 * 1000;

interface Person {
  id: string;
  name: string;
}

/** Responsável e prazo de revisão (ADR 0039). A rota já conferiu que a pessoa vê o rascunho da página. */
@Injectable()
export class ReviewsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReviewsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    this.timer.unref();
  }

  async check(): Promise<void> {
    await this.remind().catch((error: unknown) =>
      this.logger.warn(`Aviso de revisão não enviado: ${String(error)}`),
    );
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async get(workspaceId: string, pageId: string): Promise<PageReview | null> {
    const { spaceId } = await this.wiki.getPage(workspaceId, pageId);
    const row = await this.row(workspaceId, pageId);
    if (!row) return null;
    const owner = row.ownerId
      ? (await spaceAudience(this.db, spaceId)).find(({ userId }) => userId === row.ownerId)
      : undefined;
    return {
      owner: owner ? { id: owner.userId, name: owner.name } : null,
      months: row.months,
      dueAt: row.dueAt?.toISOString() ?? null,
      overdue: row.dueAt !== null && row.dueAt <= new Date(),
      reviewed: row.reviewedAt
        ? { at: row.reviewedAt.toISOString(), by: row.reviewedBy ?? '' }
        : null,
    };
  }

  /** Páginas com a revisão vencida no workspace. */
  async overdue(workspaceId: string): Promise<string[]> {
    const rows = await this.db
      .select({ pageId: pageReview.pageId })
      .from(pageReview)
      .where(and(eq(pageReview.workspaceId, workspaceId), lte(pageReview.dueAt, sql`now()`)));
    return rows.map(({ pageId }) => pageId);
  }

  async set(
    workspaceId: string,
    pageId: string,
    { ownerId, months }: PageReviewInput,
    author: Person,
  ): Promise<PageReview | null> {
    const { title, spaceId } = await this.wiki.getPage(workspaceId, pageId);
    const owner = ownerId
      ? (await spaceAudience(this.db, spaceId)).find(({ userId }) => userId === ownerId)
      : null;
    if (owner === undefined)
      throw new BadRequestException('O responsável precisa ter acesso à página.');
    const where = and(eq(pageReview.workspaceId, workspaceId), eq(pageReview.pageId, pageId));
    await this.db.transaction(async (tx) => {
      if (!owner) {
        const removed = await tx
          .delete(pageReview)
          .where(where)
          .returning({ id: pageReview.pageId });
        if (!removed.length) return;
      } else {
        // Mudar só o responsável mantém o prazo; mudar o intervalo conta a partir da última revisão.
        const dueAt = months ? sql`now() + make_interval(months => ${months})` : null;
        await tx
          .insert(pageReview)
          .values({ pageId, workspaceId, ownerId, months, dueAt })
          .onConflictDoUpdate({
            target: pageReview.pageId,
            set: {
              ownerId,
              months,
              dueAt: months
                ? sql`case when ${pageReview.months} = ${months} then ${pageReview.dueAt}
                    else coalesce(${pageReview.reviewedAt}, now()) + make_interval(months => ${months}) end`
                : null,
              // Responsável novo numa página já vencida também é avisado.
              notifiedAt: null,
            },
          });
      }
      await recordAudit(tx, {
        workspaceId,
        actor: userActor(author),
        action: 'page.review_set',
        target: { type: 'page', id: pageId, label: title },
        pageId,
        data: { owner: owner?.name ?? null, months },
      });
    });
    return this.get(workspaceId, pageId);
  }

  /** Marca como revisada hoje e conta o prazo de novo. */
  async done(workspaceId: string, pageId: string, person: Person, role: Role): Promise<PageReview> {
    const { title } = await this.wiki.getPage(workspaceId, pageId);
    const row = await this.row(workspaceId, pageId);
    if (!row?.months) throw new ConflictException('A página não tem prazo de revisão.');
    if (row.ownerId !== person.id && !can(role, 'staging:write'))
      throw new ForbiddenException('Só o responsável ou quem edita pode marcar como revisada.');
    await this.db.transaction(async (tx) => {
      await tx
        .update(pageReview)
        .set({
          reviewedAt: new Date(),
          reviewedBy: person.name,
          notifiedAt: null,
          dueAt: sql`now() + make_interval(months => ${pageReview.months})`,
        })
        .where(eq(pageReview.pageId, pageId));
      await recordAudit(tx, {
        workspaceId,
        actor: userActor(person),
        action: 'page.reviewed',
        target: { type: 'page', id: pageId, label: title },
        pageId,
      });
    });
    return (await this.get(workspaceId, pageId))!;
  }

  /** Avisa uma vez por vencimento. Página na lixeira espera: o aviso sai se ela voltar. */
  async remind(): Promise<void> {
    const due = await this.db
      .select({ pageId: pageReview.pageId })
      .from(pageReview)
      .innerJoin(page, eq(page.id, pageReview.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .where(
        and(
          lte(pageReview.dueAt, sql`now()`),
          isNull(pageReview.notifiedAt),
          isNull(page.deletedAt),
          isNull(space.deletedAt),
        ),
      );
    for (const { pageId } of due)
      await this.db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(pageReview)
          .set({ notifiedAt: new Date() })
          .where(
            and(
              eq(pageReview.pageId, pageId),
              isNull(pageReview.notifiedAt),
              lte(pageReview.dueAt, sql`now()`),
            ),
          )
          .returning();
        if (claimed?.dueAt) await notifyReviewDue(tx, { ...claimed, dueAt: claimed.dueAt });
      });
  }

  private async row(workspaceId: string, pageId: string) {
    const [row] = await this.db
      .select()
      .from(pageReview)
      .where(and(eq(pageReview.workspaceId, workspaceId), eq(pageReview.pageId, pageId)));
    return row;
  }
}
