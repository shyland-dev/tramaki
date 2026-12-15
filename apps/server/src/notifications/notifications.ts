import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { and, eq, gt, schema, sql } from '@tramaki/db';
import type { NotificationDataByType, NotificationType } from '@tramaki/shared';
import type { DbOrTx } from '../audit/audit.js';
import { CHANGE_DELAY_MS } from '../events/workspace-events.js';

/**
 * Canal por pessoa (ADR 0028), em memória do processo, como o do workspace (ADR 0018): avisa só
 * que há novidade; a tela busca a lista pela API.
 */
const bus = new EventEmitter();
bus.setMaxListeners(0);

/** Avisa as abas abertas da pessoa. Espera o commit da transação, como os avisos do workspace. */
export function publishUserNotice(userId: string): void {
  setTimeout(() => bus.emit(userId), CHANGE_DELAY_MS).unref();
}

/** Escuta os avisos de uma pessoa. Devolve a função que para de escutar. */
export function onUserNotice(userId: string, listener: () => void): () => void {
  bus.on(userId, listener);
  return () => bus.off(userId, listener);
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
  if (created.length > 0) publishUserNotice(input.userId);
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
