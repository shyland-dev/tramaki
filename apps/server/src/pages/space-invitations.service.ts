import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, schema, type Db } from '@tramaki/db';
import { recordAudit, type Actor, type DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { touchNotifications } from '../notifications/notifications.js';

const { space, spaceInvitation, spaceMember, member } = schema;

/** Resposta da pessoa convidada para um space restrito (ADR 0028). */
@Injectable()
export class SpaceInvitationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Aceita ou recusa. Convite de outra pessoa, ou de workspace de que ela saiu, é 404. */
  async answer(userId: string, invitationId: string, accept: boolean, actor: Actor): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [invitation] = await tx
        .select({
          status: spaceInvitation.status,
          workspaceId: spaceInvitation.workspaceId,
          spaceId: spaceInvitation.spaceId,
          spaceName: space.name,
        })
        .from(spaceInvitation)
        .innerJoin(space, and(eq(space.id, spaceInvitation.spaceId), isNull(space.deletedAt)))
        .innerJoin(
          member,
          and(
            eq(member.workspaceId, spaceInvitation.workspaceId),
            eq(member.userId, spaceInvitation.userId),
          ),
        )
        .where(and(eq(spaceInvitation.id, invitationId), eq(spaceInvitation.userId, userId)))
        .limit(1)
        // Espera quem estiver cancelando o mesmo convite e lê o status final.
        .for('update', { of: spaceInvitation });
      if (!invitation) throw new NotFoundException('Convite não encontrado');
      if (invitation.status !== 'pending')
        throw new ConflictException('Este convite já foi respondido ou cancelado.');

      await tx
        .update(spaceInvitation)
        .set({ status: accept ? 'accepted' : 'rejected', decidedAt: new Date() })
        .where(eq(spaceInvitation.id, invitationId));
      const { workspaceId, spaceId, spaceName } = invitation;
      if (accept)
        await tx.insert(spaceMember).values({ workspaceId, spaceId, userId }).onConflictDoNothing();
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: accept ? 'space.joined' : 'space.invitation_rejected',
        target: { type: 'space', id: spaceId, label: spaceName },
      });
      await touchNotifications(tx, invitationId);
    });
  }
}

/**
 * A pessoa saiu do workspace: sai dos spaces restritos e perde os convites pendentes. Se voltar,
 * precisa ser convidada de novo.
 */
export async function leaveSpaces(db: DbOrTx, workspaceId: string, userId: string): Promise<void> {
  await db
    .delete(spaceMember)
    .where(and(eq(spaceMember.workspaceId, workspaceId), eq(spaceMember.userId, userId)));
  const canceled = await db
    .update(spaceInvitation)
    .set({ status: 'canceled', decidedAt: new Date() })
    .where(
      and(
        eq(spaceInvitation.workspaceId, workspaceId),
        eq(spaceInvitation.userId, userId),
        eq(spaceInvitation.status, 'pending'),
      ),
    )
    .returning({ id: spaceInvitation.id });
  for (const { id } of canceled) await touchNotifications(db, id);
}
