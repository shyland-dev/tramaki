import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNull, schema, type Db } from '@tramaki/db';
import { can, isRole, type Permission, type Role } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

/**
 * O que a pessoa vê no workspace (ADR 0025): spaces restritos sem ela, e as páginas deles, ficam de
 * fora das listas (busca, mapa, atividade, Publicado...).
 */
export interface Scope {
  role: Role;
  hiddenSpaces: ReadonlySet<string>;
  hiddenPages: ReadonlySet<string>;
}

/**
 * Escopo por workspace: toda rota de domínio passa por aqui antes de tocar em dados.
 * Quem não é membro recebe 404 (não revela se o workspace existe); membro sem permissão, 403.
 */
@Injectable()
export class WorkspaceAccess {
  constructor(@Inject(DB) private readonly db: Db) {}

  async roleOf(userId: string, workspaceId: string): Promise<Role | null> {
    const [row] = await this.db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, userId)))
      .limit(1);
    return row && isRole(row.role) ? row.role : null;
  }

  async require(userId: string, workspaceId: string, permission: Permission): Promise<Role> {
    const role = await this.roleOf(userId, workspaceId);
    if (!role) throw new NotFoundException('Workspace não encontrado');
    if (!can(role, permission)) throw new ForbiddenException('Sem permissão para esta ação');
    return role;
  }

  /** Como `require`, e o space precisa estar visível; senão 404, como se não existisse. */
  async requireSpace(
    userId: string,
    workspaceId: string,
    spaceId: string,
    permission: Permission,
  ): Promise<Role> {
    const role = await this.require(userId, workspaceId, permission);
    if ((await this.hiddenSpaces(userId, workspaceId, role)).has(spaceId))
      throw new NotFoundException('Space não encontrado');
    return role;
  }

  /** Como `require`, e a página precisa estar num space visível; senão 404. */
  async requirePage(
    userId: string,
    workspaceId: string,
    pageId: string,
    permission: Permission,
  ): Promise<Role> {
    const role = await this.require(userId, workspaceId, permission);
    const hidden = await this.hiddenSpaces(userId, workspaceId, role);
    if (!hidden.size) return role;
    const [row] = await this.db
      .select({ spaceId: schema.page.spaceId })
      .from(schema.page)
      .where(and(eq(schema.page.workspaceId, workspaceId), eq(schema.page.id, pageId)))
      .limit(1);
    if (row && hidden.has(row.spaceId)) throw new NotFoundException('Página não encontrada');
    return role;
  }

  /** Papel e o que fica de fora das listas para esta pessoa. */
  async scope(userId: string, workspaceId: string, permission: Permission): Promise<Scope> {
    const role = await this.require(userId, workspaceId, permission);
    const hiddenSpaces = await this.hiddenSpaces(userId, workspaceId, role);
    if (!hiddenSpaces.size) return { role, hiddenSpaces, hiddenPages: new Set() };
    const pages = await this.db
      .select({ id: schema.page.id })
      .from(schema.page)
      .where(
        and(
          eq(schema.page.workspaceId, workspaceId),
          inArray(schema.page.spaceId, [...hiddenSpaces]),
        ),
      );
    return { role, hiddenSpaces, hiddenPages: new Set(pages.map((page) => page.id)) };
  }

  /** Spaces restritos de que a pessoa não faz parte. Admin e dono veem todos. */
  private async hiddenSpaces(
    userId: string,
    workspaceId: string,
    role: Role,
  ): Promise<Set<string>> {
    if (can(role, 'workspace:manage')) return new Set();
    const { space, spaceMember } = schema;
    const rows = await this.db
      .select({ id: space.id })
      .from(space)
      .leftJoin(spaceMember, and(eq(spaceMember.spaceId, space.id), eq(spaceMember.userId, userId)))
      .where(
        and(
          eq(space.workspaceId, workspaceId),
          eq(space.restricted, true),
          isNull(spaceMember.userId),
        ),
      );
    return new Set(rows.map((row) => row.id));
  }
}
