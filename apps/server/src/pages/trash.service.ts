import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, schema, sql, type Db } from '@tramaki/db';
import type { PageNode, Space, TrashItem } from '@tramaki/shared';
import { recordAudit, type Actor } from '../audit/audit.js';
import { rethrowUniqueViolation } from '../common/validation.js';
import { DB } from '../db/db.token.js';
import { publishPageChange } from '../events/workspace-events.js';
import { WikiService } from './wiki.service.js';

const { auditEvent, page, productionHead, space } = schema;

/** O que saiu junto tem a mesma data de exclusão, até o microssegundo (o `Date` do JS perde isso). */
const pageBatch = sql<string>`${page.deletedAt}::text`;
const spaceBatch = sql<string>`${space.deletedAt}::text`;

/**
 * Lixeira (ADR 0034): excluir nunca apagou nada do banco. Cada item é uma exclusão inteira, a página com as
 * subpáginas ou o space com as páginas, e volta como estava, inclusive publicada.
 */
@Injectable()
export class TrashService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
  ) {}

  async list(workspaceId: string): Promise<TrashItem[]> {
    const [spaces, pages, heads, events] = await Promise.all([
      this.db
        .select({
          id: space.id,
          name: space.name,
          deletedAt: space.deletedAt,
          batch: spaceBatch,
        })
        .from(space)
        .where(and(eq(space.workspaceId, workspaceId), isNotNull(space.deletedAt))),
      this.db
        .select({
          id: page.id,
          parentId: page.parentId,
          title: page.title,
          spaceId: page.spaceId,
          spaceName: space.name,
          spaceDeletedAt: space.deletedAt,
          deletedAt: page.deletedAt,
          batch: pageBatch,
        })
        .from(page)
        .innerJoin(space, eq(space.id, page.spaceId))
        .where(and(eq(page.workspaceId, workspaceId), isNotNull(page.deletedAt))),
      this.db
        .select({ pageId: productionHead.pageId })
        .from(productionHead)
        .where(eq(productionHead.workspaceId, workspaceId)),
      this.db
        .select({ targetId: auditEvent.targetId, name: auditEvent.actorName })
        .from(auditEvent)
        .where(
          and(
            eq(auditEvent.workspaceId, workspaceId),
            inArray(auditEvent.action, ['page.deleted', 'space.deleted']),
          ),
        )
        .orderBy(desc(auditEvent.createdAt)),
    ]);
    const published = new Set(heads.map((head) => head.pageId));
    const deletedBy = new Map<string, string>();
    for (const { targetId, name } of events)
      if (targetId && !deletedBy.has(targetId)) deletedBy.set(targetId, name);

    const byId = new Map(pages.map((row) => [row.id, row]));
    const groups = new Map<string, { pages: number; published: number }>();
    const rootOf = (row: (typeof pages)[number]): (typeof pages)[number] => {
      const parent = row.parentId ? byId.get(row.parentId) : undefined;
      return parent?.batch === row.batch ? rootOf(parent) : row;
    };
    const add = (id: string, pageId: string) => {
      const group = groups.get(id) ?? { pages: 0, published: 0 };
      group.pages++;
      if (published.has(pageId)) group.published++;
      groups.set(id, group);
    };
    const roots = new Set<string>();
    const spaceBatches = new Map(spaces.map((row) => [row.id, row.batch]));
    for (const row of pages) {
      // Space excluído: as páginas que saíram com ele contam nele; as de antes esperam ele voltar.
      if (row.spaceDeletedAt) {
        if (spaceBatches.get(row.spaceId) === row.batch) add(row.spaceId, row.id);
        continue;
      }
      const root = rootOf(row);
      roots.add(root.id);
      add(root.id, row.id);
    }
    const item = (id: string, deletedAt: Date | null) => ({
      id,
      deletedAt: deletedAt!.toISOString(),
      deletedBy: deletedBy.get(id) ?? null,
      pages: groups.get(id)?.pages ?? 0,
      published: groups.get(id)?.published ?? 0,
    });
    return [
      ...spaces.map((row) => ({
        type: 'space' as const,
        label: row.name,
        spaceId: row.id,
        spaceName: row.name,
        ...item(row.id, row.deletedAt),
      })),
      ...pages
        .filter((row) => roots.has(row.id))
        .map((row) => ({
          type: 'page' as const,
          label: row.title,
          spaceId: row.spaceId,
          spaceName: row.spaceName,
          ...item(row.id, row.deletedAt),
        })),
    ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** Volta a página e as subpáginas que saíram com ela. Sem a página-mãe, ela volta no topo do space. */
  async restorePage(workspaceId: string, pageId: string, actor: Actor): Promise<PageNode> {
    let restored: string[] = [];
    try {
      restored = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({
            title: page.title,
            spaceId: page.spaceId,
            parentId: page.parentId,
            spaceDeletedAt: space.deletedAt,
          })
          .from(page)
          .innerJoin(space, eq(space.id, page.spaceId))
          .where(
            and(eq(page.workspaceId, workspaceId), eq(page.id, pageId), isNotNull(page.deletedAt)),
          )
          .for('update');
        if (!row) throw new NotFoundException('A página não está na lixeira');
        if (row.spaceDeletedAt)
          throw new ConflictException('O space da página foi excluído. Restaure o space primeiro.');
        const subtree = await tx.execute<{ id: string; slug: string }>(sql`
          with recursive subtree as (
            select id, slug, deleted_at from ${page} where id = ${pageId}
            union all
            select child.id, child.slug, child.deleted_at
            from ${page} child join subtree on child.parent_id = subtree.id
            where child.deleted_at = subtree.deleted_at
          )
          select id, slug from subtree
        `);
        const taken = new Set(
          (
            await tx
              .select({ slug: page.slug })
              .from(page)
              .where(and(eq(page.spaceId, row.spaceId), isNull(page.deletedAt)))
          ).map((other) => other.slug),
        );
        // Outra página pegou o endereço enquanto esta estava na lixeira.
        for (const { id, slug } of subtree.rows) {
          const free = freeSlug(slug, taken);
          taken.add(free);
          if (free !== slug) await tx.update(page).set({ slug: free }).where(eq(page.id, id));
        }
        const ids = subtree.rows.map((node) => node.id);
        await tx.update(page).set({ deletedAt: null }).where(inArray(page.id, ids));
        if (row.parentId) {
          const [parent] = await tx
            .select({ id: page.id })
            .from(page)
            .where(and(eq(page.id, row.parentId), isNull(page.deletedAt)));
          if (!parent) await tx.update(page).set({ parentId: null }).where(eq(page.id, pageId));
        }
        await recordAudit(tx, {
          workspaceId,
          actor,
          action: 'page.restored',
          target: { type: 'page', id: pageId, label: row.title },
          pageId,
          data: { pages: ids.length },
        });
        return ids;
      });
    } catch (error) {
      rethrowUniqueViolation(error, 'O endereço da página está em uso. Tente de novo.');
    }
    for (const id of restored) publishPageChange(workspaceId, id);
    return this.wiki.getPage(workspaceId, pageId);
  }

  /** Volta o space e as páginas que saíram com ele. As excluídas antes continuam na lixeira. */
  async restoreSpace(workspaceId: string, spaceId: string, actor: Actor): Promise<Space> {
    let restored: string[] = [];
    try {
      restored = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ name: space.name, slug: space.slug, batch: spaceBatch })
          .from(space)
          .where(
            and(
              eq(space.workspaceId, workspaceId),
              eq(space.id, spaceId),
              isNotNull(space.deletedAt),
            ),
          )
          .for('update');
        if (!row) throw new NotFoundException('O space não está na lixeira');
        const live = await tx
          .select({ slug: space.slug })
          .from(space)
          .where(and(eq(space.workspaceId, workspaceId), isNull(space.deletedAt)));
        await tx
          .update(space)
          .set({ deletedAt: null, slug: freeSlug(row.slug, new Set(live.map((s) => s.slug))) })
          .where(eq(space.id, spaceId));
        const pages = await tx
          .update(page)
          .set({ deletedAt: null })
          .where(and(eq(page.spaceId, spaceId), sql`${page.deletedAt} = ${row.batch}::timestamptz`))
          .returning({ id: page.id });
        await recordAudit(tx, {
          workspaceId,
          actor,
          action: 'space.restored',
          target: { type: 'space', id: spaceId, label: row.name },
          data: { pages: pages.length },
        });
        return pages.map(({ id }) => id);
      });
    } catch (error) {
      rethrowUniqueViolation(error, 'O endereço do space está em uso. Tente de novo.');
    }
    for (const id of restored) publishPageChange(workspaceId, id);
    return this.wiki.getSpace(workspaceId, spaceId);
  }
}

/** `guia`, ou `guia-2`, `guia-3`... quando o endereço já tem dono. */
function freeSlug(slug: string, taken: ReadonlySet<string>): string {
  let free = slug;
  for (let n = 2; taken.has(free); n++) {
    const suffix = `-${n}`;
    free = slug.slice(0, 48 - suffix.length).replace(/-+$/, '') + suffix;
  }
  return free;
}
