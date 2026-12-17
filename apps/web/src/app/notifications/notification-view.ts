import { isRole, ROLE_LABELS_BY_LOCALE, type AppNotification } from '@tramaki/shared';
import type { Locale } from '../i18n/locale';
import type { Messages } from '../i18n/pt-br';

export { notificationLink, notificationQuery } from '@tramaki/shared';

/** Frase do aviso no idioma atual. */
export function notificationText(item: AppNotification, t: Messages, locale: Locale): string {
  const n = t.notifications;
  switch (item.type) {
    case 'workspace.invitation': {
      const role = item.data.role;
      const label = role && isRole(role) ? ROLE_LABELS_BY_LOCALE[locale][role] : (role ?? '');
      return n.workspaceInvitation(item.data.actorName, item.data.workspaceName, label);
    }
    case 'space.invitation':
      return n.spaceInvitation(item.data.actorName, item.data.spaceName);
    case 'promotion.requested':
      return n.promotionRequested(item.data.actorName, item.data.pageTitle);
    case 'promotion.approved':
      return n.promotionApproved(item.data.actorName, item.data.pageTitle);
    case 'promotion.rejected':
      return n.promotionRejected(item.data.actorName, item.data.pageTitle);
    case 'page.mention':
      return n.mention(item.data.actorName, item.data.pageTitle);
    case 'task.assigned':
      return n.taskAssigned(item.data.actorName, item.data.pageTitle);
    case 'page.review_due':
      return n.reviewDue(item.data.pageTitle);
    case 'page.published':
      return n.pagePublished(item.data.pageTitle);
    case 'promotion.mention':
      return n.promotionMention(item.data.actorName, item.data.pageTitle);
    case 'comment.mention':
      return n.commentMention(item.data.actorName, item.data.pageTitle);
    case 'comment.reply':
      return n.commentReply(item.data.actorName, item.data.pageTitle);
  }
}

/** Ícone do tipo de aviso. */
export function notificationIcon(item: AppNotification): string {
  switch (item.type) {
    case 'workspace.invitation':
      return 'people';
    case 'space.invitation':
      return 'lock';
    case 'promotion.requested':
      return 'send';
    case 'promotion.approved':
      return 'patch-check';
    case 'promotion.rejected':
      return 'x-circle';
    case 'page.mention':
    case 'promotion.mention':
    case 'comment.mention':
      return 'at';
    case 'task.assigned':
      return 'list-check';
    case 'page.review_due':
      return 'calendar-x';
    case 'page.published':
      return 'globe2';
    case 'comment.reply':
      return 'chat-left-text';
  }
}
