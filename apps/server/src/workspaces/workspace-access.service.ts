import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, schema, type Db } from '@tramaki/db';
import { can, isRole, type Permission, type Role } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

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
}
