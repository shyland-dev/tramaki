import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, schema, sql, type Db, type SQL } from '@tramaki/db';
import {
  ADMIN_PAGE_SIZE,
  type AdminList,
  type AdminListQuery,
  type AdminUser,
  type AdminUserUpdate,
  type AdminWorkspace,
} from '@tramaki/shared';
import type { Actor, DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { ADMIN_CONFIG, adminSource, recordInstanceEvent, type AdminConfig } from './instance.js';

const { instanceUser, member, page, session, user, workspace } = schema;

/**
 * Administração da instalação (ADR 0030): contas e workspaces, sem conteúdo. Nada aqui dá acesso a
 * um workspace: quem não é membro continua recebendo 404 nas rotas dele.
 */
@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ADMIN_CONFIG) private readonly config: AdminConfig,
  ) {}

  async users({ q, offset }: AdminListQuery): Promise<AdminList<AdminUser>> {
    const where = q ? matches(q, sql`${user.name}`, sql`${user.email}`) : undefined;
    const [rows, total] = await Promise.all([
      this.selectUsers(where).limit(ADMIN_PAGE_SIZE).offset(offset),
      this.db.$count(user, where),
    ]);
    return { items: rows.map((row) => this.userView(row)), total };
  }

  async workspaces({ q, offset }: AdminListQuery): Promise<AdminList<AdminWorkspace>> {
    const where = q ? matches(q, sql`${workspace.name}`, sql`${workspace.slug}`) : undefined;
    const [rows, total] = await Promise.all([
      this.db
        .select({
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
          createdAt: workspace.createdAt,
          members: this.db.$count(member, eq(member.workspaceId, workspace.id)),
          pages: this.db.$count(page, eq(page.workspaceId, workspace.id)),
        })
        .from(workspace)
        .where(where)
        .orderBy(desc(workspace.createdAt), workspace.id)
        .limit(ADMIN_PAGE_SIZE)
        .offset(offset),
      this.db.$count(workspace, where),
    ]);
    const owners = rows.length
      ? await this.db
          .select({ workspaceId: member.workspaceId, name: user.name })
          .from(member)
          .innerJoin(user, eq(user.id, member.userId))
          .where(
            and(
              eq(member.role, 'owner'),
              inArray(
                member.workspaceId,
                rows.map((row) => row.id),
              ),
            ),
          )
      : [];
    return {
      total,
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        owners: owners.filter((owner) => owner.workspaceId === row.id).map((owner) => owner.name),
      })),
    };
  }

  async update(actor: Actor, userId: string, input: AdminUserUpdate): Promise<AdminUser> {
    const target = await this.target(actor, userId);
    await this.db.transaction(async (tx) => {
      if (input.blocked !== undefined) await this.setBlocked(tx, actor, target, input.blocked);
      if (input.admin !== undefined) await this.setAdmin(tx, actor, target, input.admin);
    });
    return this.user(userId);
  }

  /** Encerra todas as sessões da pessoa: ela precisa entrar de novo em todos os aparelhos. */
  async endSessions(actor: Actor, userId: string): Promise<void> {
    const target = await this.user(userId);
    await this.db.transaction(async (tx) => {
      const ended = await tx
        .delete(session)
        .where(eq(session.userId, userId))
        .returning({ id: session.id });
      if (!ended.length) return;
      await recordInstanceEvent(tx, {
        actor,
        action: 'user.sessions_ended',
        target: accountTarget(target),
        data: { sessions: ended.length },
      });
    });
  }

  private async setBlocked(
    tx: DbOrTx,
    actor: Actor,
    target: AdminUser,
    blocked: boolean,
  ): Promise<void> {
    if (blocked === Boolean(target.blockedAt)) return;
    // Bloquear também tira o admin: desbloquear não devolve um poder que ninguém reviu.
    const values = blocked ? { blockedAt: new Date(), admin: false } : { blockedAt: null };
    await tx
      .insert(instanceUser)
      .values({ userId: target.id, ...values })
      .onConflictDoUpdate({ target: instanceUser.userId, set: values });
    if (blocked) await tx.delete(session).where(eq(session.userId, target.id));
    await recordInstanceEvent(tx, {
      actor,
      action: blocked ? 'user.blocked' : 'user.unblocked',
      target: accountTarget(target),
    });
  }

  private async setAdmin(
    tx: DbOrTx,
    actor: Actor,
    target: AdminUser,
    admin: boolean,
  ): Promise<void> {
    if (admin === Boolean(target.admin)) return;
    if (admin && target.blockedAt)
      throw new ConflictException('Desbloqueie a conta antes de dar o acesso de admin.');
    await tx
      .insert(instanceUser)
      .values({ userId: target.id, admin })
      .onConflictDoUpdate({ target: instanceUser.userId, set: { admin } });
    await recordInstanceEvent(tx, {
      actor,
      action: admin ? 'admin.granted' : 'admin.revoked',
      target: accountTarget(target),
    });
  }

  /** Conta que pode ser alterada: nem a própria, nem a de quem é admin pelo servidor. */
  private async target(actor: Actor, userId: string): Promise<AdminUser> {
    if (actor.id === userId) throw new ConflictException('Você não pode alterar a própria conta.');
    const target = await this.user(userId);
    if (target.admin === 'env')
      throw new ConflictException('Esta conta é admin pelo ADMIN_EMAILS: mude no servidor.');
    return target;
  }

  private async user(userId: string): Promise<AdminUser> {
    const [row] = await this.selectUsers(eq(user.id, userId)).limit(1);
    if (!row) throw new NotFoundException('Conta não encontrada');
    return this.userView(row);
  }

  private selectUsers(where: SQL | undefined) {
    return this.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        image: user.image,
        createdAt: user.createdAt,
        granted: instanceUser.admin,
        blockedAt: instanceUser.blockedAt,
        lastSeenAt: sql<
          string | null
        >`(select max(${session.updatedAt}) from ${session} where ${session.userId} = ${user.id})`,
        sessions: this.db.$count(session, eq(session.userId, user.id)),
        workspaces: this.db.$count(member, eq(member.userId, user.id)),
      })
      .from(user)
      .leftJoin(instanceUser, eq(instanceUser.userId, user.id))
      .where(where)
      .orderBy(desc(user.createdAt), user.id)
      .$dynamic();
  }

  private userView({
    granted,
    ...row
  }: Awaited<ReturnType<AdminService['selectUsers']>>[number]): AdminUser {
    return {
      ...row,
      admin: adminSource(this.config, row, granted ?? false),
      blockedAt: row.blockedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: row.lastSeenAt ? new Date(row.lastSeenAt).toISOString() : null,
    };
  }
}

const accountTarget = (target: AdminUser) => ({
  type: 'user',
  id: target.id,
  label: `${target.name} (${target.email})`,
});

/** Busca por trecho, sem diferenciar maiúsculas, com os curingas do LIKE escapados. */
function matches(q: string, ...columns: SQL[]): SQL {
  const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  return sql`(${sql.join(
    columns.map((column) => sql`${column} ilike ${pattern}`),
    sql` or `,
  )})`;
}
