import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { and, eq, gt, isNull, schema, sql } from '@tramaki/db';
import {
  can,
  inMentionGroup,
  mentionedIn,
  mentionGroupOf,
  type NotificationDataByType,
  type NotificationType,
  type Permission,
} from '@tramaki/shared';
import {
  collectMentions,
  countTasksWith,
  mentionMarkdown,
  toMarkdown,
} from '@tramaki/shared/editor';
import type { Actor, DbOrTx } from '../audit/audit.js';
import { LiveChannel } from '../events/live-channel.js';
import { CHANGE_DELAY_MS } from '../events/workspace-events.js';

/**
 * Canal por pessoa (ADR 0028), em memória do processo, como o do workspace (ADR 0018): avisa só
 * que há novidade; a tela busca a lista pela API.
 */
export const userNotices = new LiveChannel<'1'>('notification');

/**
 * Avisa as abas abertas da pessoa: a lista de notificações ou os workspaces dela mudaram. Espera o
 * commit da transação, como os avisos do workspace.
 */
export function publishUserNotice(userId: string): void {
  setTimeout(() => userNotices.publish(userId, '1'), CHANGE_DELAY_MS).unref();
}

export interface NotifyInput<T extends NotificationType> {
  userId: string;
  workspaceId: string;
  type: T;
  /** Convite, pedido de publicação ou página: repetir a mesma referência não cria outro aviso. */
  refId: string;
  data: NotificationDataByType[T];
}

/** Grava a notificação (uma por pessoa, tipo e referência) e avisa a pessoa. */
export async function notify<T extends NotificationType>(
  db: DbOrTx,
  input: NotifyInput<T>,
): Promise<void> {
  const created = await db
    .insert(schema.notification)
    .values({ id: randomUUID(), ...input })
    .onConflictDoNothing()
    .returning({ id: schema.notification.id });
  if (created.length === 0) return;
  publishUserNotice(input.userId);
  const { id } = created[0]!;
  setTimeout(() => noticeBus.emit('created', id), CHANGE_DELAY_MS).unref();
}

const noticeBus = new EventEmitter();
noticeBus.setMaxListeners(0);

/** Cada notificação nova, depois do commit (aviso no aparelho, ADR 0037). */
export function onNotification(listener: (id: string) => void): () => void {
  noticeBus.on('created', listener);
  return () => noticeBus.off('created', listener);
}

/** Avisa quem recebeu notificações de uma referência (ex.: o convite foi aceito ou cancelado). */
export async function touchNotifications(db: DbOrTx, refId: string): Promise<void> {
  const owners = await db
    .selectDistinct({ userId: schema.notification.userId })
    .from(schema.notification)
    .where(eq(schema.notification.refId, refId));
  for (const { userId } of owners) publishUserNotice(userId);
}

/** Convite pendente com os nomes que a notificação mostra. */
function invitationQuery(db: DbOrTx) {
  const { invitation, workspace, user } = schema;
  return db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
      inviterName: user.name,
    })
    .from(invitation)
    .innerJoin(workspace, eq(workspace.id, invitation.workspaceId))
    .innerJoin(user, eq(user.id, invitation.inviterId));
}

type PendingInvitation = Awaited<ReturnType<typeof invitationQuery>>[number];

function notifyInvitation(db: DbOrTx, userId: string, row: PendingInvitation) {
  return notify(db, {
    userId,
    workspaceId: row.workspaceId,
    type: 'workspace.invitation',
    refId: row.id,
    data: {
      invitationId: row.id,
      role: row.role,
      workspaceName: row.workspaceName,
      workspaceSlug: row.workspaceSlug,
      actorName: row.inviterName,
    },
  });
}

/**
 * Convite novo para workspace (ADR 0028, opção 1): a notificação vai para a conta com o email do
 * convite se o email dela está confirmado ou, no servidor sem email, se a conta já existia agora
 * (o convite fica preso a ela). Assim ninguém pega o convite criando uma conta com o email de
 * outra pessoa depois. Quem não tem conta continua com o link.
 */
export async function notifyWorkspaceInvitation(
  db: DbOrTx,
  invitationId: string,
  emailEnabled: boolean,
): Promise<void> {
  const [row] = await invitationQuery(db).where(eq(schema.invitation.id, invitationId)).limit(1);
  if (!row) return;
  const [account] = await db
    .select({ id: schema.user.id, emailVerified: schema.user.emailVerified })
    .from(schema.user)
    .where(sql`lower(${schema.user.email}) = ${row.email.toLowerCase()}`)
    .limit(1);
  if (!account || (emailEnabled && !account.emailVerified)) return;
  await notifyInvitation(db, account.id, row);
}

/**
 * A pessoa acabou de confirmar o email (ou entrou por um provedor que já confirma, como o Google):
 * os convites pendentes para esse email viram notificação.
 */
export async function notifyPendingInvitations(
  db: DbOrTx,
  user: { id: string; email: string; emailVerified: boolean },
): Promise<void> {
  if (!user.emailVerified) return;
  const rows = await invitationQuery(db).where(
    and(
      sql`lower(${schema.invitation.email}) = ${user.email.toLowerCase()}`,
      eq(schema.invitation.status, 'pending'),
      gt(schema.invitation.expiresAt, new Date()),
    ),
  );
  for (const row of rows) await notifyInvitation(db, user.id, row);
}

/** Convite para space restrito: a pessoa é membro do workspace e já tem conta. */
export async function notifySpaceInvitation(
  db: DbOrTx,
  input: {
    invitationId: string;
    workspaceId: string;
    userId: string;
    spaceName: string;
    actorName: string;
  },
): Promise<void> {
  const { invitationId, workspaceId, userId, spaceName, actorName } = input;
  const [row] = await db
    .select({ workspaceName: schema.workspace.name, workspaceSlug: schema.workspace.slug })
    .from(schema.workspace)
    .where(eq(schema.workspace.id, workspaceId))
    .limit(1);
  if (!row) return;
  await notify(db, {
    userId,
    workspaceId,
    type: 'space.invitation',
    refId: invitationId,
    data: { ...row, actorName, invitationId, spaceName },
  });
}

/**
 * Membros do workspace que veem os rascunhos do space (ADR 0025): todos, se aberto; senão a lista,
 * admins e dono. Papel sem `staging:read` neste workspace (ADR 0031) fica de fora, menos quando o
 * assunto é o Publicado (`drafts` false), que todos eles veem.
 */
export async function spaceAudience(
  db: DbOrTx,
  spaceId: string,
  drafts = true,
): Promise<{ userId: string; name: string; role: string }[]> {
  const { space, member, spaceMember, user, roleRestriction } = schema;
  const rows = await db
    .select({
      userId: member.userId,
      name: user.name,
      role: member.role,
      restricted: space.restricted,
      listed: spaceMember.userId,
    })
    .from(space)
    .innerJoin(member, eq(member.workspaceId, space.workspaceId))
    .innerJoin(user, eq(user.id, member.userId))
    .leftJoin(
      spaceMember,
      and(eq(spaceMember.spaceId, space.id), eq(spaceMember.userId, member.userId)),
    )
    .leftJoin(
      roleRestriction,
      and(
        eq(roleRestriction.workspaceId, member.workspaceId),
        eq(roleRestriction.role, member.role),
        eq(roleRestriction.permission, 'staging:read' satisfies Permission),
      ),
    )
    .where(and(eq(space.id, spaceId), drafts ? isNull(roleRestriction.role) : undefined))
    .orderBy(user.name);
  return rows
    .filter((row) => !row.restricted || row.listed !== null || can(row.role, 'workspace:manage'))
    .map(({ userId, name, role }) => ({ userId, name, role }));
}

/** Página com os nomes que a notificação mostra. */
async function pageContext(db: DbOrTx, workspaceId: string, pageId: string) {
  const { page, workspace } = schema;
  const [row] = await db
    .select({
      spaceId: page.spaceId,
      pageTitle: page.title,
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
    })
    .from(page)
    .innerJoin(workspace, eq(workspace.id, page.workspaceId))
    .where(and(eq(page.workspaceId, workspaceId), eq(page.id, pageId), isNull(page.deletedAt)))
    .limit(1);
  return row;
}

interface PromotionNotice {
  workspaceId: string;
  promotionId: string;
  pageId: string;
  actor: Actor;
  /** Mensagem do pedido ou comentário da decisão: quem foi citado com `@[Nome]` é avisado. */
  comment?: string | undefined;
}

/**
 * Citados no comentário, menos quem escreveu e quem já recebeu o aviso do próprio pedido
 * (`alreadyNotified`). O pedido e a decisão avisam separado.
 */
async function notifyCommentMentions(
  db: DbOrTx,
  where: 'request' | 'decision',
  { workspaceId, promotionId, pageId, actor, comment }: PromotionNotice,
  alreadyNotified: (person: { userId: string; role: string }) => boolean,
): Promise<void> {
  if (!comment) return;
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  const audience = await spaceAudience(db, spaceId);
  const mentioned = mentionedIn(comment, audience);
  for (const person of audience) {
    const author = actor.type === 'user' && person.userId === actor.id;
    if (!mentioned.has(person.userId) || author || alreadyNotified(person)) continue;
    await notify(db, {
      userId: person.userId,
      workspaceId,
      type: 'promotion.mention',
      refId: `${promotionId}:${where}`,
      data: { ...names, actorName: actor.name, promotionId, pageId },
    });
  }
}

async function notifyPromotion(
  db: DbOrTx,
  type: 'promotion.requested' | 'promotion.approved' | 'promotion.rejected',
  { workspaceId, promotionId, pageId, actor }: PromotionNotice,
  receives: (person: { userId: string; role: string }) => boolean,
): Promise<void> {
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  for (const person of await spaceAudience(db, spaceId)) {
    if (!receives(person)) continue;
    await notify(db, {
      userId: person.userId,
      workspaceId,
      type,
      refId: promotionId,
      data: { ...names, actorName: actor.name, promotionId, pageId },
    });
  }
}

/**
 * Pedido de publicação aberto: avisa quem pode aprovar e vê o space, menos quem pediu. Se foi um
 * agente de IA, a pessoa dona dele também é avisada, porque ainda precisa revisar (regra 3).
 */
export async function notifyPromotionRequested(db: DbOrTx, notice: PromotionNotice): Promise<void> {
  const requester = notice.actor.type === 'user' ? notice.actor.id : null;
  const reviews = ({ userId, role }: { userId: string; role: string }) =>
    can(role, 'promotion:approve') && userId !== requester;
  await notifyPromotion(db, 'promotion.requested', notice, reviews);
  await notifyCommentMentions(db, 'request', notice, reviews);
}

/**
 * Pessoa por trás do pedido: quem pediu ou, se foi um agente de IA, a pessoa dona dele. Vem da
 * auditoria, porque o pedido de um agente não guarda o usuário.
 */
export async function promotionAuthor(
  db: DbOrTx,
  {
    workspaceId,
    pageId,
    promotionId,
  }: Pick<PromotionNotice, 'workspaceId' | 'pageId' | 'promotionId'>,
): Promise<string | null> {
  const { auditEvent } = schema;
  const [request] = await db
    .select({ userId: auditEvent.actorId })
    .from(auditEvent)
    .where(
      and(
        eq(auditEvent.workspaceId, workspaceId),
        eq(auditEvent.pageId, pageId),
        eq(auditEvent.action, 'promotion.requested'),
        sql`${auditEvent.data}->>'promotionId' = ${promotionId}`,
      ),
    )
    .limit(1);
  return request?.userId ?? null;
}

/**
 * Pedido aprovado ou recusado: avisa quem pediu, se ainda vê o space e não foi a própria pessoa que
 * decidiu. O autor vem da auditoria, que guarda também a pessoa dona do agente de IA.
 */
export async function notifyPromotionDecided(
  db: DbOrTx,
  status: 'approved' | 'rejected',
  notice: PromotionNotice,
): Promise<void> {
  const requester = await promotionAuthor(db, notice);
  if (status === 'approved') await notifyFollowers(db, notice, requester);
  await notifyCommentMentions(db, 'decision', notice, ({ userId }) => userId === requester);
  if (!requester || requester === notice.actor.id) return;
  await notifyPromotion(db, `promotion.${status}`, notice, ({ userId }) => userId === requester);
}

/**
 * Menções novas numa página salva: avisa cada pessoa que vê o space, uma vez por página. Nova é a que
 * não estava no Markdown anterior (`previousMd`); quem já estava citado não recebe aviso da edição de
 * outra pessoa. `authors` é quem editou: ninguém é avisado só pela própria edição.
 * Menção numa tarefa a mais que antes é uma tarefa passada para a pessoa (ADR 0038): o aviso é outro e vale
 * também para quem já estava citado na página.
 */
export async function notifyMentions(
  db: DbOrTx,
  input: {
    workspaceId: string;
    pageId: string;
    content: Parameters<typeof collectMentions>[0];
    previousMd: string;
    authors: { id: string | null; name: string }[];
  },
): Promise<void> {
  const { workspaceId, pageId, content, previousMd, authors } = input;
  const contentMd = toMarkdown(content);
  const mentions = [...collectMentions(content)].map(([id, label]) => {
    const text = mentionMarkdown(label);
    const tasks = countTasksWith(contentMd, text);
    return {
      id,
      group: mentionGroupOf(id),
      isNew: !previousMd.includes(text),
      tasks: tasks > countTasksWith(previousMd, text) ? tasks : 0,
    };
  });
  if (!mentions.some(({ isNew, tasks }) => isNew || tasks)) return;
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  for (const { userId, role } of await spaceAudience(db, spaceId)) {
    const others = authors.filter((author) => author.id !== userId);
    const own = mentions.filter(({ id, group }) =>
      group ? inMentionGroup(role, group) : id === userId,
    );
    const tasks = own.reduce((total, mention) => total + mention.tasks, 0);
    if (!others.length || !own.some((mention) => mention.isNew || mention.tasks)) continue;
    await notify(db, {
      userId,
      workspaceId,
      type: tasks ? 'task.assigned' : 'page.mention',
      // Cada tarefa a mais na página é um aviso novo; a menção é uma por página.
      refId: tasks ? `${pageId}:task:${tasks}` : pageId,
      data: { ...names, actorName: others.map((author) => author.name).join(', '), pageId },
    });
  }
}

/**
 * Comentário novo (ADR 0036): avisa os citados e, numa resposta, quem já está na conversa. Uma pessoa
 * recebe um aviso só por comentário, e ninguém é avisado do próprio. O aviso não leva o texto.
 */
export async function notifyComment(
  db: DbOrTx,
  input: {
    workspaceId: string;
    pageId: string;
    threadId: string;
    commentId: string;
    body: string;
    author: { id: string; name: string };
  },
): Promise<void> {
  const { workspaceId, pageId, threadId, commentId, body, author } = input;
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  const audience = await spaceAudience(db, spaceId);
  const mentioned = mentionedIn(body, audience);
  const talking = await db
    .selectDistinct({ userId: schema.comment.authorId })
    .from(schema.comment)
    .where(eq(schema.comment.threadId, threadId));
  const participants = new Set(talking.map((row) => row.userId));
  for (const { userId } of audience) {
    if (userId === author.id) continue;
    const cited = mentioned.has(userId);
    if (!cited && !participants.has(userId)) continue;
    await notify(db, {
      userId,
      workspaceId,
      type: cited ? 'comment.mention' : 'comment.reply',
      refId: commentId,
      data: { ...names, actorName: author.name, pageId, threadId },
    });
  }
}

/** Revisão vencida (ADR 0039): avisa o responsável ou, se ele não vê mais a página, quem administra. */
export async function notifyReviewDue(
  db: DbOrTx,
  review: { workspaceId: string; pageId: string; ownerId: string | null; dueAt: Date },
): Promise<void> {
  const { workspaceId, pageId, ownerId, dueAt } = review;
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  const audience = await spaceAudience(db, spaceId);
  const owner = audience.find(({ userId }) => userId === ownerId);
  const people = owner ? [owner] : audience.filter(({ role }) => can(role, 'workspace:manage'));
  for (const { userId } of people)
    await notify(db, {
      userId,
      workspaceId,
      type: 'page.review_due',
      refId: `${pageId}:review:${dueAt.toISOString()}`,
      data: { ...names, actorName: owner?.name ?? '', pageId },
    });
}

/** Página publicada (ADR 0040): avisa quem a segue, menos quem aprovou e quem pediu (já recebe o dele). */
async function notifyFollowers(
  db: DbOrTx,
  { workspaceId, promotionId, pageId, actor }: PromotionNotice,
  requester: string | null,
): Promise<void> {
  const { pageMark } = schema;
  const followers = await db
    .select({ userId: pageMark.userId })
    .from(pageMark)
    .where(and(eq(pageMark.pageId, pageId), eq(pageMark.following, true)));
  const following = new Set(followers.map(({ userId }) => userId));
  if (requester) following.delete(requester);
  if (actor.id) following.delete(actor.id);
  if (!following.size) return;
  const context = await pageContext(db, workspaceId, pageId);
  if (!context) return;
  const { spaceId, ...names } = context;
  for (const { userId } of await spaceAudience(db, spaceId, false))
    if (following.has(userId))
      await notify(db, {
        userId,
        workspaceId,
        type: 'page.published',
        refId: promotionId,
        data: { ...names, actorName: actor.name, pageId },
      });
}
