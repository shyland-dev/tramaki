import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, isNotNull, schema, sql, type Db, type SQL } from '@tramaki/db';
import {
  ADMIN_PAGE_SIZE,
  type AdminList,
  type AdminListQuery,
  type AuthConfig,
  type BackupStatus,
  type InstanceAction,
  type InstanceEvent,
  type InstanceSettings,
  type InstanceSettingsUpdate,
  type InstanceStatus,
} from '@tramaki/shared';
import type { Actor } from '../audit/audit.js';
import { AUTH_CONFIG } from '../auth/auth-config.js';
import { mcpResource, type Auth } from '../auth/auth.js';
import { matches } from '../common/search.js';
import { DB } from '../db/db.token.js';
import { AUTH } from '../mcp/mcp.token.js';
import { UpdatesService } from '../updates/updates.service.js';
import { recordInstanceEvent } from './instance.js';
import { readSettings, writeSetting } from './instance-settings.js';

/** Um backup por dia: passou de dois dias sem um bom, algo está errado. */
const BACKUP_LATE_MS = 48 * 60 * 60 * 1000;

const { collabSession, instanceBackup, instanceEvent, page, user, workspace } = schema;

/** Regras, estado e auditoria da instalação (ADR 0030). */
@Injectable()
export class InstanceService {
  private readonly startedAt = new Date().toISOString();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AUTH_CONFIG) private readonly authConfig: AuthConfig,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly updates: UpdatesService,
  ) {}

  settings(): Promise<InstanceSettings> {
    return readSettings(this.db);
  }

  async updateSettings(actor: Actor, input: InstanceSettingsUpdate): Promise<InstanceSettings> {
    return this.db.transaction(async (tx) => {
      const before = await readSettings(tx);
      for (const [key, value] of Object.entries(input)) {
        const from = before[key as keyof InstanceSettings];
        if (value === from) continue;
        await writeSetting(tx, key, value);
        await recordInstanceEvent(tx, {
          actor,
          action: 'settings.updated',
          target: { type: 'setting', id: key, label: key },
          data: { from, to: value },
        });
      }
      return readSettings(tx);
    });
  }

  async status(): Promise<InstanceStatus> {
    const [info, database, users, workspaces, pages, openSessions, backup] = await Promise.all([
      this.updates.info(),
      this.db.execute<{ version: string; size: string }>(
        sql`select current_setting('server_version') as version, pg_database_size(current_database()) as size`,
      ),
      this.db.$count(user),
      this.db.$count(workspace),
      this.db.$count(page),
      this.db.$count(collabSession, eq(collabSession.status, 'open')),
      this.backup(),
    ]);
    const { emailEnabled, ssoEnabled, semanticSearch } = this.authConfig;
    return {
      version: info.current,
      latest: info.latest && { version: info.latest.version, url: info.latest.url },
      startedAt: this.startedAt,
      memoryBytes: process.memoryUsage.rss(),
      database: {
        version: database.rows[0]!.version.split(' ')[0]!,
        sizeBytes: Number(database.rows[0]!.size),
      },
      counts: { users, workspaces, pages, openSessions },
      backup,
      features: {
        email: emailEnabled,
        sso: ssoEnabled,
        semanticSearch,
        mcp: Boolean(mcpResource({ PUBLIC_URL: String(this.auth.options.baseURL) })),
      },
    };
  }

  private async backup(): Promise<BackupStatus | null> {
    const newest = (where: SQL) =>
      this.db
        .select()
        .from(instanceBackup)
        .where(where)
        .orderBy(desc(instanceBackup.createdAt))
        .limit(1);
    const [[good], [failed]] = await Promise.all([
      newest(isNotNull(instanceBackup.file)),
      newest(isNotNull(instanceBackup.error)),
    ]);
    if (!good && !failed) return null;
    return {
      last: good
        ? {
            at: good.createdAt.toISOString(),
            file: good.file!,
            sizeBytes: good.sizeBytes ?? 0,
            pages: good.pages ?? 0,
          }
        : null,
      failure:
        failed && (!good || failed.createdAt > good.createdAt)
          ? { at: failed.createdAt.toISOString(), error: failed.error! }
          : null,
      late: !good || Date.now() - good.createdAt.getTime() > BACKUP_LATE_MS,
    };
  }

  async events({ q, offset }: AdminListQuery): Promise<AdminList<InstanceEvent>> {
    const where = q
      ? matches(q, sql`${instanceEvent.actorName}`, sql`${instanceEvent.targetLabel}`)
      : undefined;
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(instanceEvent)
        .where(where)
        .orderBy(desc(instanceEvent.createdAt), instanceEvent.id)
        .limit(ADMIN_PAGE_SIZE)
        .offset(offset),
      this.db.$count(instanceEvent, where),
    ]);
    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        actor: { id: row.actorId, name: row.actorName },
        action: row.action as InstanceAction,
        target: { type: row.targetType, id: row.targetId, label: row.targetLabel },
        data: row.data as Record<string, unknown>,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
}
