import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, schema, sql, type Db } from '@tramaki/db';
import {
  isInvitationNotification,
  type AppNotification,
  type InvitationNotificationState,
  type NotificationList,
} from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { publishUserNotice } from './notifications.js';

/** Quantas notificações a lista mostra (as mais novas). */
export const NOTIFICATION_LIMIT = 50;

/** Situação do convite para a notificação: pendente vencido vira `expired` (o de space não vence). */
export function invitationNotificationState(
  status: string,
  expiresAt: Date | null,
  now = new Date(),
): InvitationNotificationState {
  if (status === 'pending') return expiresAt && expiresAt <= now ? 'expired' : 'pending';
  if (status === 'accepted' || status === 'rejected') return status;
  return 'canceled';
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(userId: string, onlyUnread = false): Promise<NotificationList> {
    const { notification, invitation, spaceInvitation } = schema;
    const rows = await this.db
      .select({
        id: notification.id,
        type: notification.type,
        workspaceId: notification.workspaceId,
        data: notification.data,
        readAt: notification.readAt,
        createdAt: notification.createdAt,
        invitationStatus: invitation.status,
        invitationExpiresAt: invitation.expiresAt,
        spaceInvitationStatus: spaceInvitation.status,
      })
      .from(notification)
      // O Better Auth não apaga convites: aceito, recusado e cancelado mudam só o status.
      .leftJoin(
        invitation,
        and(eq(notification.type, 'workspace.invitation'), eq(invitation.id, notification.refId)),
      )
      .leftJoin(
        spaceInvitation,
        and(eq(notification.type, 'space.invitation'), eq(spaceInvitation.id, notification.refId)),
      )
      .where(
        and(eq(notification.userId, userId), onlyUnread ? isNull(notification.readAt) : undefined),
      )
      .orderBy(desc(notification.createdAt))
      .limit(NOTIFICATION_LIMIT);

    const items = rows.map((row) => {
      const item = {
        id: row.id,
        type: row.type,
        workspaceId: row.workspaceId,
        data: row.data,
        read: row.readAt !== null,
        createdAt: row.createdAt.toISOString(),
      } as AppNotification;
      if (isInvitationNotification(item.type)) {
        const status = row.invitationStatus ?? row.spaceInvitationStatus;
        item.state = status
          ? invitationNotificationState(status, row.invitationExpiresAt)
          : 'canceled';
      }
      return item;
    });

    const [count] = await this.db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notification)
      .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
    return { items, unread: count?.unread ?? 0 };
  }

  /** Marca como lidas ou não lidas (todas, ou só os ids passados) as notificações da pessoa. */
  async setRead(userId: string, read: boolean, ids?: string[]): Promise<void> {
    const { notification } = schema;
    const changed = await this.db
      .update(notification)
      .set({ readAt: read ? new Date() : null })
      .where(
        and(
          eq(notification.userId, userId),
          read ? isNull(notification.readAt) : isNotNull(notification.readAt),
          ids ? inArray(notification.id, ids) : undefined,
        ),
      )
      .returning({ id: notification.id });
    // As outras abas e aparelhos da pessoa acompanham.
    if (changed.length > 0) publishUserNotice(userId);
  }
}
