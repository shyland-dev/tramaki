import { Inject, Injectable } from '@nestjs/common';
import { and, eq, schema, type Db } from '@tramaki/db';
import {
  isRestrictable,
  RESTRICTABLE_ROLES,
  type RestrictablePermission,
  type RestrictableRole,
  type RoleRestrictions,
} from '@tramaki/shared';
import { recordAudit, type Actor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';

const { roleRestriction, workspace } = schema;

/** Permissões tiradas dos papéis por workspace (ADR 0031). Quem chama confere `workspace:manage`. */
@Injectable()
export class RoleRestrictionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(workspaceId: string): Promise<RoleRestrictions> {
    const rows = await this.db
      .select({ role: roleRestriction.role, permission: roleRestriction.permission })
      .from(roleRestriction)
      .where(eq(roleRestriction.workspaceId, workspaceId));
    return Object.fromEntries(
      RESTRICTABLE_ROLES.map((role) => [
        role,
        rows
          .filter((row) => row.role === role && isRestrictable(role, row.permission))
          .map((row) => row.permission),
      ]),
    ) as RoleRestrictions;
  }

  /** Sem mudança (já estava assim), não grava evento na auditoria. */
  async set(
    workspaceId: string,
    input: { role: RestrictableRole; permission: RestrictablePermission; allowed: boolean },
    actor: Actor,
  ): Promise<void> {
    const { role, permission, allowed } = input;
    await this.db.transaction(async (tx) => {
      const changed = allowed
        ? await tx
            .delete(roleRestriction)
            .where(
              and(
                eq(roleRestriction.workspaceId, workspaceId),
                eq(roleRestriction.role, role),
                eq(roleRestriction.permission, permission),
              ),
            )
            .returning({ role: roleRestriction.role })
        : await tx
            .insert(roleRestriction)
            .values({ workspaceId, role, permission })
            .onConflictDoNothing()
            .returning({ role: roleRestriction.role });
      if (!changed.length) return;
      const [row] = await tx
        .select({ name: workspace.name })
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        .limit(1);
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'workspace.permission_changed',
        target: { type: 'workspace', id: workspaceId, label: row?.name ?? '' },
        data: { role, permission, allowed },
      });
    });
  }
}
