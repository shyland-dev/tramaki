import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, schema, sql, type Db } from '@tramaki/db';
import type {
  AppNotification,
  InvitationNotificationState,
  NotificationList,
} from '@tramaki/shared';
import { DB } from '../db/db.token.js';

/** Quantas notificações a lista mostra (as mais novas). */
export const NOTIFICATION_LIMIT = 50;

/** Situação do convite para a notificação: pendente vencido vira `expired`. */
export function invitationNotificationState(
  status: string,
  expiresAt: Date,
  now = new Date(),
): InvitationNotificationState {
  if (status === 'pending') return expiresAt <= now ? 'expired' : 'pending';
  if (status === 'accepted' || status === 'rejected') return status;
  return 'canceled';
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(userId: string): Promise<NotificationList> {
    const { notification, invitation } = schema;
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
      })
      .from(notification)
      // O Better Auth não apaga convites: aceito, recusado e cancelado mudam só o status.
      .leftJoin(
        invitation,
        and(eq(notification.type, 'workspace.invitation'), eq(invitation.id, notification.refId)),
      )
      .where(eq(notification.userId, userId))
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
      if (row.type === 'workspace.invitation')
        item.state =
          row.invitationStatus && row.invitationExpiresAt
            ? invitationNotificationState(row.invitationStatus, row.invitationExpiresAt)
            : 'canceled';
      return item;
    });

    const [count] = await this.db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notification)
      .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
    return { items, unread: count?.unread ?? 0 };
  }

  /** Marca como lidas (todas, ou só os ids passados) as notificações da pessoa. */
  async markRead(userId: string, ids?: string[]): Promise<void> {
    const { notification } = schema;
    await this.db
      .update(notification)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notification.userId, userId),
          isNull(notification.readAt),
          ids ? inArray(notification.id, ids) : undefined,
        ),
      );
  }
}
