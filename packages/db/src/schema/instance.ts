// Administração da instalação (ADR 0030). São as únicas tabelas próprias sem workspace_id: elas falam
// da instalação inteira, só o /admin as lê e nenhuma guarda conteúdo de workspace.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { auditActorType } from './audit.ts';
import { user } from './auth.ts';

/**
 * Situação de uma conta na instalação. Fora da tabela `user` para nenhum campo daqui ser gravável
 * pelas rotas do Better Auth (ex.: update-user). Sem linha = conta comum.
 */
export const instanceUser = pgTable('instance_user', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** Admin dado por outro admin. Quem está em ADMIN_EMAILS é admin sem precisar de linha. */
  admin: boolean('admin').notNull().default(false),
  blockedAt: timestamp('blocked_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Auditoria da instalação: o que os admins globais fizeram. Append-only, como a dos workspaces. */
export const instanceEvent = pgTable(
  'instance_event',
  {
    id: text('id').primaryKey(),
    actorType: auditActorType('actor_type').notNull(),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    /** Ex.: `user.blocked`, `admin.granted` (INSTANCE_ACTIONS). */
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    targetLabel: text('target_label').notNull(),
    /** Detalhes do evento. Nunca segredos. */
    data: jsonb('data').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('instance_event_created_idx').on(table.createdAt)],
);

/** Configurações da instalação feitas no /admin. Sem linha = padrão do código. */
export const instanceSetting = pgTable('instance_setting', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Backups automáticos do self-host (ADR 0035). Quem grava é o container de backup, direto no banco. */
export const instanceBackup = pgTable('instance_backup', {
  id: text('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Nulo quando falhou. */
  file: text('file'),
  sizeBytes: bigint('size_bytes', { mode: 'number' }),
  /** Páginas contadas depois de restaurar o arquivo num banco temporário. */
  pages: integer('pages'),
  seconds: integer('seconds').notNull(),
  error: text('error'),
});
