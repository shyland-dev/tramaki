import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, notInArray, schema, sql, type Db } from '@tramaki/db';
import {
  slugOr,
  type PageCreate,
  type PageNode,
  type PageUpdate,
  type Space,
  type SpaceAccess,
  type SpaceAccessSettings,
  type SpaceCreate,
  type SpacePerson,
  type SpaceUpdate,
} from '@tramaki/shared';
import { rethrowUniqueViolation } from '../common/validation.js';
import type { Actor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import {
  notifySpaceInvitation,
  spaceAudience,
  touchNotifications,
} from '../notifications/notifications.js';

const { space, page, pageLink, spaceInvitation, spaceMember, member } = schema;

const spaceColumns = {
  id: space.id,
  workspaceId: space.workspaceId,
  name: space.name,
  slug: space.slug,
  description: space.description,
  restricted: space.restricted,
};
const pageColumns = {
  id: page.id,
  spaceId: page.spaceId,
  parentId: page.parentId,
  title: page.title,
  slug: page.slug,
  position: page.position,
};

/**
 * Spaces e páginas. Toda query filtra por workspace_id e ignora o que foi excluído (soft delete).
 * A permissão já foi conferida no controller (WorkspaceAccess).
 */
@Injectable()
export class WikiService {
  constructor(@Inject(DB) private readonly db: Db) {}

  listSpaces(workspaceId: string): Promise<Space[]> {
    return this.db
      .select(spaceColumns)
      .from(space)
      .where(and(eq(space.workspaceId, workspaceId), isNull(space.deletedAt)))
      .orderBy(asc(space.name));
  }

  async getSpace(workspaceId: string, spaceId: string): Promise<Space> {
    const [row] = await this.db
      .select(spaceColumns)
      .from(space)
      .where(
        and(eq(space.workspaceId, workspaceId), eq(space.id, spaceId), isNull(space.deletedAt)),
      )
      .limit(1);
    if (!row) throw new NotFoundException('Space não encontrado');
    return row;
  }

  async createSpace(workspaceId: string, input: SpaceCreate): Promise<Space> {
    try {
      const [row] = await this.db
        .insert(space)
        .values({
          id: randomUUID(),
          workspaceId,
          name: input.name,
          slug: slugOr(input.slug, input.name),
          description: input.description ?? null,
        })
        .returning(spaceColumns);
      return row!;
    } catch (error) {
      rethrowUniqueViolation(error, 'Já existe um space com esse slug.');
    }
  }

  async updateSpace(workspaceId: string, spaceId: string, input: SpaceUpdate): Promise<Space> {
    await this.getSpace(workspaceId, spaceId);
    if (Object.keys(input).length === 0) return this.getSpace(workspaceId, spaceId);
    try {
      const [row] = await this.db
        .update(space)
        .set(input)
        .where(and(eq(space.workspaceId, workspaceId), eq(space.id, spaceId)))
        .returning(spaceColumns);
      return row!;
    } catch (error) {
      rethrowUniqueViolation(error, 'Já existe um space com esse slug.');
    }
  }

  /** Quem vê o space, para as sugestões do `@` no editor (ADR 0028). */
  async spacePeople(workspaceId: string, spaceId: string): Promise<SpacePerson[]> {
    await this.getSpace(workspaceId, spaceId);
    return (await spaceAudience(this.db, spaceId)).map(({ userId, name }) => ({
      id: userId,
      name,
    }));
  }

  /** Quem acessa o space: aberto ou restrito a algumas pessoas (ADR 0025). */
  async spaceAccess(workspaceId: string, spaceId: string): Promise<SpaceAccess> {
    const { restricted } = await this.getSpace(workspaceId, spaceId);
    const rows = await this.db
      .select({ userId: spaceMember.userId })
      .from(spaceMember)
      .where(and(eq(spaceMember.workspaceId, workspaceId), eq(spaceMember.spaceId, spaceId)));
    const pending = await this.db
      .select({ userId: spaceInvitation.userId })
      .from(spaceInvitation)
      .where(
        and(
          eq(spaceInvitation.workspaceId, workspaceId),
          eq(spaceInvitation.spaceId, spaceId),
          eq(spaceInvitation.status, 'pending'),
        ),
      );
    return {
      restricted,
      userIds: rows.map((row) => row.userId),
      pendingIds: pending.map((row) => row.userId),
    };
  }

  /**
   * Troca o acesso do space. Só aceita membros do workspace. Quem já está no space continua; quem é
   * novo na lista recebe um convite e entra quando aceitar (ADR 0028); quem saiu da lista perde o
   * acesso ou tem o convite cancelado. Abrir o space esvazia a lista e cancela os convites.
   */
  async setSpaceAccess(
    workspaceId: string,
    spaceId: string,
    input: SpaceAccessSettings,
    actor: Actor,
  ): Promise<SpaceAccess> {
    const { name: spaceName } = await this.getSpace(workspaceId, spaceId);
    const userIds = input.restricted ? [...new Set(input.userIds)] : [];
    if (userIds.length) {
      const members = await this.db
        .select({ userId: member.userId })
        .from(member)
        .where(and(eq(member.workspaceId, workspaceId), inArray(member.userId, userIds)));
      if (members.length !== userIds.length)
        throw new BadRequestException('Só dá para dar acesso a membros do workspace.');
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(space)
        .set({ restricted: input.restricted })
        .where(and(eq(space.workspaceId, workspaceId), eq(space.id, spaceId)));
      // Primeiro os convites: um aceite no mesmo instante termina antes e cai na remoção abaixo.
      const canceled = await tx
        .update(spaceInvitation)
        .set({ status: 'canceled', decidedAt: new Date() })
        .where(
          and(
            eq(spaceInvitation.spaceId, spaceId),
            eq(spaceInvitation.status, 'pending'),
            notInArray(spaceInvitation.userId, userIds),
          ),
        )
        .returning({ id: spaceInvitation.id });
      for (const { id } of canceled) await touchNotifications(tx, id);
      await tx
        .delete(spaceMember)
        .where(and(eq(spaceMember.spaceId, spaceId), notInArray(spaceMember.userId, userIds)));
      const current = await tx
        .select({ userId: spaceMember.userId })
        .from(spaceMember)
        .where(eq(spaceMember.spaceId, spaceId));

      const inside = new Set(current.map((row) => row.userId));
      const invited = userIds.filter((userId) => !inside.has(userId));
      if (!invited.length) return;
      // Quem já tinha convite pendente continua com ele (índice único), sem outro aviso.
      const created = await tx
        .insert(spaceInvitation)
        .values(invited.map((userId) => ({ id: randomUUID(), workspaceId, spaceId, userId })))
        .onConflictDoNothing()
        .returning({ id: spaceInvitation.id, userId: spaceInvitation.userId });
      for (const { id, userId } of created)
        await notifySpaceInvitation(tx, {
          invitationId: id,
          workspaceId,
          userId,
          spaceName,
          actorName: actor.name,
        });
    });
    return this.spaceAccess(workspaceId, spaceId);
  }

  /** Soft delete do space e das páginas dele; os convites pendentes são cancelados. */
  async deleteSpace(workspaceId: string, spaceId: string): Promise<void> {
    await this.getSpace(workspaceId, spaceId);
    const now = new Date();
    const canceled = await this.db.transaction(async (tx) => {
      await tx
        .update(page)
        .set({ deletedAt: now })
        .where(and(eq(page.spaceId, spaceId), isNull(page.deletedAt)));
      await tx.update(space).set({ deletedAt: now }).where(eq(space.id, spaceId));
      return tx
        .update(spaceInvitation)
        .set({ status: 'canceled', decidedAt: now })
        .where(and(eq(spaceInvitation.spaceId, spaceId), eq(spaceInvitation.status, 'pending')))
        .returning({ id: spaceInvitation.id });
    });
    for (const { id } of canceled) await touchNotifications(this.db, id);
  }

  async listPages(workspaceId: string, spaceId: string): Promise<PageNode[]> {
    await this.getSpace(workspaceId, spaceId);
    return this.db
      .select(pageColumns)
      .from(page)
      .where(
        and(eq(page.workspaceId, workspaceId), eq(page.spaceId, spaceId), isNull(page.deletedAt)),
      )
      .orderBy(asc(page.position), asc(page.title));
  }

  /** Todas as páginas do workspace (sugestões de link e detecção de link quebrado). */
  listAllPages(workspaceId: string): Promise<PageNode[]> {
    return this.db
      .select(pageColumns)
      .from(page)
      .innerJoin(space, eq(space.id, page.spaceId))
      .where(
        and(eq(page.workspaceId, workspaceId), isNull(page.deletedAt), isNull(space.deletedAt)),
      )
      .orderBy(asc(page.title));
  }

  /** Páginas (não excluídas) que citam `pageId` na revisão mais recente: o painel "Mencionada em". */
  async backlinks(workspaceId: string, pageId: string): Promise<PageNode[]> {
    await this.getPage(workspaceId, pageId);
    return this.db
      .select(pageColumns)
      .from(pageLink)
      .innerJoin(page, eq(page.id, pageLink.sourcePageId))
      .where(
        and(
          eq(pageLink.workspaceId, workspaceId),
          eq(pageLink.targetPageId, pageId),
          isNull(page.deletedAt),
        ),
      )
      .orderBy(asc(page.title));
  }

  async getPage(workspaceId: string, pageId: string): Promise<PageNode> {
    const [row] = await this.db
      .select(pageColumns)
      .from(page)
      .where(and(eq(page.workspaceId, workspaceId), eq(page.id, pageId), isNull(page.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundException('Página não encontrada');
    return row;
  }

  async createPage(
    workspaceId: string,
    spaceId: string,
    userId: string,
    input: PageCreate,
  ): Promise<PageNode> {
    await this.getSpace(workspaceId, spaceId);
    const parentId = input.parentId ?? null;
    if (parentId) await this.requireParent(workspaceId, spaceId, parentId);
    // Nova página entra no fim da lista de irmãs.
    const [{ next } = { next: 0 }] = await this.db
      .select({ next: sql<number>`coalesce(max(${page.position}) + 1, 0)::int` })
      .from(page)
      .where(
        and(
          eq(page.spaceId, spaceId),
          parentId ? eq(page.parentId, parentId) : isNull(page.parentId),
          isNull(page.deletedAt),
        ),
      );
    try {
      const [row] = await this.db
        .insert(page)
        .values({
          id: randomUUID(),
          workspaceId,
          spaceId,
          parentId,
          title: input.title,
          slug: slugOr(input.slug, input.title),
          position: next,
          createdBy: userId,
        })
        .returning(pageColumns);
      return row!;
    } catch (error) {
      rethrowUniqueViolation(error, 'Já existe uma página com esse slug neste space.');
    }
  }

  async updatePage(workspaceId: string, pageId: string, input: PageUpdate): Promise<PageNode> {
    const current = await this.getPage(workspaceId, pageId);
    if (input.parentId) {
      await this.requireParent(workspaceId, current.spaceId, input.parentId);
      if (await this.isSelfOrDescendant(pageId, input.parentId)) {
        throw new BadRequestException('A página não pode ficar dentro dela mesma.');
      }
    }
    if (Object.keys(input).length === 0) return current;
    try {
      const [row] = await this.db
        .update(page)
        .set(input)
        .where(and(eq(page.workspaceId, workspaceId), eq(page.id, pageId)))
        .returning(pageColumns);
      return row!;
    } catch (error) {
      rethrowUniqueViolation(error, 'Já existe uma página com esse slug neste space.');
    }
  }

  /** Soft delete da página e de todas as descendentes. */
  async deletePage(workspaceId: string, pageId: string): Promise<void> {
    await this.getPage(workspaceId, pageId);
    await this.db.execute(sql`
      with recursive subtree as (
        select id from ${page} where id = ${pageId}
        union all
        select child.id from ${page} child join subtree on child.parent_id = subtree.id
        where child.deleted_at is null
      )
      update ${page} set deleted_at = now(), updated_at = now()
      where workspace_id = ${workspaceId} and id in (select id from subtree)
    `);
  }

  private async requireParent(workspaceId: string, spaceId: string, parentId: string) {
    const parent = await this.getPage(workspaceId, parentId).catch(() => null);
    if (!parent || parent.spaceId !== spaceId) {
      throw new BadRequestException('Página pai inválida.');
    }
  }

  // true se `candidateId` é a própria página ou está abaixo dela (mover criaria um ciclo).
  private async isSelfOrDescendant(pageId: string, candidateId: string): Promise<boolean> {
    const result = await this.db.execute<{ found: boolean }>(sql`
      with recursive subtree as (
        select id from ${page} where id = ${pageId}
        union all
        select child.id from ${page} child join subtree on child.parent_id = subtree.id
      )
      select exists (select 1 from subtree where id = ${candidateId}) as found
    `);
    return Boolean(result.rows[0]?.found);
  }
}
