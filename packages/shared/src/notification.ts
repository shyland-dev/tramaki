import { z } from 'zod';

/**
 * Notificações dentro do app (ADR 0028). O aviso leva só nomes e ids; abrir o que ele aponta
 * passa pelas rotas e permissões de sempre.
 */
export const NOTIFICATION_TYPES = [
  'workspace.invitation',
  'space.invitation',
  'promotion.requested',
  'promotion.approved',
  'promotion.rejected',
  'page.mention',
  'task.assigned',
  'page.review_due',
  'page.published',
  'promotion.mention',
  'comment.mention',
  'comment.reply',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Comum a todos: o workspace onde aconteceu e quem fez. */
interface NotificationBase {
  workspaceName: string;
  workspaceSlug: string;
  actorName: string;
}

type CommentNotice = NotificationBase & { threadId: string; pageId: string; pageTitle: string };

export interface NotificationDataByType {
  'workspace.invitation': NotificationBase & { invitationId: string; role: string | null };
  'space.invitation': NotificationBase & { invitationId: string; spaceName: string };
  'promotion.requested': NotificationBase & {
    promotionId: string;
    pageId: string;
    pageTitle: string;
  };
  'promotion.approved': NotificationBase & {
    promotionId: string;
    pageId: string;
    pageTitle: string;
  };
  'promotion.rejected': NotificationBase & {
    promotionId: string;
    pageId: string;
    pageTitle: string;
  };
  'page.mention': NotificationBase & { pageId: string; pageTitle: string };
  'task.assigned': NotificationBase & { pageId: string; pageTitle: string };
  /** `actorName` é o responsável, ou vazio se ele saiu. */
  'page.review_due': NotificationBase & { pageId: string; pageTitle: string };
  'page.published': NotificationBase & { pageId: string; pageTitle: string };
  'promotion.mention': NotificationBase & {
    promotionId: string;
    pageId: string;
    pageTitle: string;
  };
  'comment.mention': CommentNotice;
  'comment.reply': CommentNotice;
}

/** Situação de um convite, para mostrar Aceitar e Recusar só enquanto vale. */
export type InvitationNotificationState =
  'pending' | 'accepted' | 'rejected' | 'canceled' | 'expired';

export type AppNotification = {
  [T in NotificationType]: {
    id: string;
    type: T;
    workspaceId: string;
    data: NotificationDataByType[T];
    read: boolean;
    createdAt: string;
    /** Só nos convites. */
    state?: InvitationNotificationState;
  };
}[NotificationType];

export interface NotificationList {
  items: AppNotification[];
  unread: number;
}

/** Tipos com Aceitar e Recusar. */
export function isInvitationNotification(type: NotificationType): boolean {
  return type === 'workspace.invitation' || type === 'space.invitation';
}

/** `POST /api/me/notifications/read`: sem `ids`, vale para todas; `read: false` volta para não lida. */
export const notificationsReadSchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).max(100).optional(),
    read: z.boolean().default(true),
  })
  .refine((value) => value.read || value.ids !== undefined, { path: ['ids'] });
export type NotificationsRead = z.infer<typeof notificationsReadSchema>;

/** Para onde o aviso leva. Convite pendente não tem link: primeiro aceita. */
export function notificationLink(item: AppNotification): string[] | null {
  const workspace = ['/w', item.data.workspaceSlug];
  switch (item.type) {
    case 'workspace.invitation':
    case 'space.invitation':
      return item.state === 'accepted' ? workspace : null;
    case 'promotion.requested':
    case 'promotion.approved':
    case 'promotion.rejected':
    case 'promotion.mention':
      return [...workspace, 'publish', item.data.promotionId];
    case 'page.mention':
    case 'task.assigned':
    case 'page.review_due':
    case 'comment.mention':
    case 'comment.reply':
      return [...workspace, 'p', item.data.pageId];
    case 'page.published':
      return [...workspace, 'p', item.data.pageId, 'prod'];
  }
}

/** Comentário: a página abre já na conversa. */
export function notificationQuery(item: AppNotification): { comment: string } | null {
  return 'threadId' in item.data ? { comment: item.data.threadId } : null;
}
