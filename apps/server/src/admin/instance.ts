import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull, schema, type Db } from '@tramaki/db';
import type { InstanceAction, InstanceAdminSource } from '@tramaki/shared';
import type { Actor, DbOrTx } from '../audit/audit.js';

const { instanceEvent, instanceUser } = schema;

/** Quem é admin pela configuração do servidor (`ADMIN_EMAILS`). */
export interface AdminConfig {
  /** Emails em minúsculas. */
  emails: ReadonlySet<string>;
  /** Com SMTP, o email precisa estar confirmado para valer. */
  requireVerified: boolean;
}

export const ADMIN_CONFIG = Symbol('ADMIN_CONFIG');

export function adminConfig(env: { ADMIN_EMAILS: string[] }, emailEnabled: boolean): AdminConfig {
  return {
    emails: new Set(env.ADMIN_EMAILS.map((email) => email.toLowerCase())),
    requireVerified: emailEnabled,
  };
}

export interface AccountIdentity {
  email: string;
  emailVerified: boolean;
}

export function adminSource(
  config: AdminConfig,
  account: AccountIdentity,
  granted: boolean,
): InstanceAdminSource {
  const listed = config.emails.has(account.email.toLowerCase());
  if (listed && (account.emailVerified || !config.requireVerified)) return 'env';
  return granted ? 'granted' : null;
}

/** Conta bloqueada por um admin da instalação: não abre sessão nem usa agentes. */
export async function isBlocked(db: DbOrTx, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: instanceUser.userId })
    .from(instanceUser)
    .where(and(eq(instanceUser.userId, userId), isNotNull(instanceUser.blockedAt)))
    .limit(1);
  return Boolean(row);
}

export async function isGrantedAdmin(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ admin: instanceUser.admin })
    .from(instanceUser)
    .where(eq(instanceUser.userId, userId))
    .limit(1);
  return row?.admin ?? false;
}

/** Grava na auditoria da instalação (append-only). Nunca passar segredos em `data`. */
export async function recordInstanceEvent(
  db: DbOrTx,
  input: {
    actor: Actor;
    action: InstanceAction;
    target: { type: string; id: string | null; label: string };
    data?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(instanceEvent).values({
    id: randomUUID(),
    actorType: input.actor.type,
    actorId: input.actor.id,
    actorName: input.actor.name,
    action: input.action,
    targetType: input.target.type,
    targetId: input.target.id,
    targetLabel: input.target.label,
    data: input.data ?? {},
  });
}
