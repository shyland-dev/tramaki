import { Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { eq, schema, sql, type Db } from '@tramaki/db';
import type { InvitationPreview, InvitationState } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

/**
 * Público: o link do convite abre sem sessão, para quem ainda não tem conta.
 * O id do convite é aleatório e só chega a quem recebeu o link; aceitar continua
 * exigindo sessão com o email do convite (Better Auth).
 */
@AllowAnonymous()
@Controller('invitations')
export class InvitationsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get(':id')
  async preview(@Param('id') id: string): Promise<InvitationPreview> {
    const { invitation, workspace, user } = schema;
    const [row] = await this.db
      .select({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        workspaceName: workspace.name,
        workspaceSlug: workspace.slug,
        inviterName: user.name,
      })
      .from(invitation)
      .innerJoin(workspace, eq(workspace.id, invitation.workspaceId))
      .innerJoin(user, eq(user.id, invitation.inviterId))
      .where(eq(invitation.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Convite não encontrado');

    const [account] = await this.db
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = lower(${row.email})`)
      .limit(1);

    return {
      id: row.id,
      email: row.email,
      role: row.role ?? 'member',
      workspaceName: row.workspaceName,
      workspaceSlug: row.workspaceSlug,
      inviterName: row.inviterName,
      accountExists: Boolean(account),
      state: invitationState(row.status, row.expiresAt),
    };
  }
}

export function invitationState(
  status: string,
  expiresAt: Date,
  now = new Date(),
): InvitationState {
  if (status !== 'pending') return 'closed';
  return expiresAt.getTime() <= now.getTime() ? 'expired' : 'pending';
}
