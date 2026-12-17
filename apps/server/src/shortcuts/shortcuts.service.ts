import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNotNull, isNull, or, schema, type Db } from '@tramaki/db';
import { MAX_RECENT, type PageMarks, type PageMarksInput, type Shortcuts } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

const { page, pageMark, productionHead, space } = schema;

/** Favoritas, recentes e seguidas de cada pessoa (ADR 0040). A rota já conferiu o acesso à página. */
@Injectable()
export class ShortcutsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** `published`: a pessoa só vê o Publicado, então página sem versão oficial fica de fora. */
  async list(
    workspaceId: string,
    userId: string,
    { hiddenSpaces, published }: { hiddenSpaces: ReadonlySet<string>; published: boolean },
  ): Promise<Shortcuts> {
    const rows = await this.db
      .select({
        id: page.id,
        title: page.title,
        spaceId: space.id,
        spaceName: space.name,
        favorite: pageMark.favorite,
        openedAt: pageMark.openedAt,
      })
      .from(pageMark)
      .innerJoin(page, eq(page.id, pageMark.pageId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .leftJoin(productionHead, eq(productionHead.pageId, page.id))
      .where(
        and(
          eq(pageMark.workspaceId, workspaceId),
          eq(pageMark.userId, userId),
          or(eq(pageMark.favorite, true), isNotNull(pageMark.openedAt)),
          isNull(page.deletedAt),
          isNull(space.deletedAt),
          published ? isNotNull(productionHead.pageId) : undefined,
        ),
      )
      .orderBy(desc(pageMark.openedAt), asc(page.title));
    const visible = rows.filter((row) => !hiddenSpaces.has(row.spaceId));
    const view = ({ id, title, spaceName }: (typeof rows)[number]) => ({ id, title, spaceName });
    return {
      favorites: visible
        .filter((row) => row.favorite)
        .sort((a, b) => a.title.localeCompare(b.title))
        .map(view),
      recent: visible
        .filter((row) => row.openedAt)
        .slice(0, MAX_RECENT)
        .map(view),
    };
  }

  /** Grava a mudança e devolve como ficou. `openedAt` põe a página entre as recentes. */
  async mark(
    workspaceId: string,
    pageId: string,
    userId: string,
    change: PageMarksInput | { openedAt: Date },
  ): Promise<PageMarks> {
    const [row] = await this.db
      .insert(pageMark)
      .values({ workspaceId, pageId, userId, ...change })
      .onConflictDoUpdate({ target: [pageMark.userId, pageMark.pageId], set: change })
      .returning({ favorite: pageMark.favorite, following: pageMark.following });
    return row!;
  }
}
