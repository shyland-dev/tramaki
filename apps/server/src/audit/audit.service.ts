import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, like, lt, not, or, schema, type Db } from '@tramaki/db';
import type { Scope } from '../workspaces/workspace-access.service.js';
import type { ActivityQuery, AuditAction, AuditEvent } from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { recordAudit, type AuditInput } from './audit.js';

const { auditEvent } = schema;

const memberActions = or(
  like(auditEvent.action, 'member.%'),
  like(auditEvent.action, 'invitation.%'),
);

/** Log de auditoria do workspace: grava e lista (mais recentes primeiro). */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Db) {}

  record(input: AuditInput): Promise<void> {
    return recordAudit(this.db, input);
  }

  /**
   * `includeMembers` false esconde eventos de membros e convites (emails e papéis). `hidden` tira os
   * eventos de spaces restritos que a pessoa não vê e das páginas deles (ADR 0025).
   */
  async list(
    workspaceId: string,
    query: ActivityQuery,
    includeMembers: boolean,
    hidden: Pick<Scope, 'hiddenSpaces' | 'hiddenPages'> = {
      hiddenSpaces: new Set(),
      hiddenPages: new Set(),
    },
  ): Promise<AuditEvent[]> {
    const hiddenPages = [...hidden.hiddenPages];
    const hiddenSpaces = [...hidden.hiddenSpaces];
    const category = {
      all: undefined,
      pages: or(
        like(auditEvent.action, 'space.%'),
        like(auditEvent.action, 'page.%'),
        like(auditEvent.action, 'workspace.%'),
        like(auditEvent.action, 'integration.%'),
      ),
      revisions: or(like(auditEvent.action, 'revision.%'), like(auditEvent.action, 'session.%')),
      promotions: like(auditEvent.action, 'promotion.%'),
      members: memberActions,
    }[query.category];
    const rows = await this.db
      .select()
      .from(auditEvent)
      .where(
        and(
          eq(auditEvent.workspaceId, workspaceId),
          query.pageId ? eq(auditEvent.pageId, query.pageId) : undefined,
          query.before ? lt(auditEvent.createdAt, new Date(query.before)) : undefined,
          includeMembers ? undefined : not(memberActions!),
          category,
          hiddenPages.length
            ? or(isNull(auditEvent.pageId), not(inArray(auditEvent.pageId, hiddenPages)))
            : undefined,
          hiddenSpaces.length
            ? not(
                and(
                  eq(auditEvent.targetType, 'space'),
                  inArray(auditEvent.targetId, hiddenSpaces),
                )!,
              )
            : undefined,
        ),
      )
      .orderBy(desc(auditEvent.createdAt), desc(auditEvent.id))
      .limit(query.limit);
    return rows.map((row) => ({
      id: row.id,
      actor: { type: row.actorType, id: row.actorId, name: row.actorName },
      action: row.action as AuditAction,
      target: { type: row.targetType, id: row.targetId, label: row.targetLabel },
      pageId: row.pageId,
      data: row.data as Record<string, unknown>,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
