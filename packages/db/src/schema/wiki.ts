// Spaces e páginas da wiki. Toda tabela tem workspace_id; "excluir" é soft delete (deleted_at).
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { workspace } from './workspace.ts';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
};

export const space = pgTable(
  'space',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    /** Restrito (ADR 0025): só quem está em `space_member`, além de admins e dono, vê o space. */
    restricted: boolean('restricted').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    // Slug único entre os spaces não excluídos do workspace.
    uniqueIndex('space_workspace_slug_idx')
      .on(table.workspaceId, table.slug)
      .where(sql`${table.deletedAt} is null`),
  ],
);

/** Quem tem acesso a um space restrito (ADR 0025). Vale o papel que a pessoa tem no workspace. */
export const spaceMember = pgTable(
  'space_member',
  {
    spaceId: text('space_id')
      .notNull()
      .references(() => space.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.userId] }),
    index('space_member_workspace_user_idx').on(table.workspaceId, table.userId),
  ],
);

/**
 * Convite para um space restrito (ADR 0028): a pessoa só entra em `space_member` quando aceita.
 * Cancelar, aceitar e recusar mudam o status; um convite novo é outra linha.
 */
export const spaceInvitation = pgTable(
  'space_invitation',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    spaceId: text('space_id')
      .notNull()
      .references(() => space.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pending', 'accepted', 'rejected', 'canceled'] })
      .notNull()
      .default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    // No máximo um convite pendente por pessoa e space.
    uniqueIndex('space_invitation_pending_idx')
      .on(table.spaceId, table.userId)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export const page = pgTable(
  'page',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    spaceId: text('space_id')
      .notNull()
      .references(() => space.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnyPgColumn => page.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    position: integer('position').notNull().default(0),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('page_space_slug_idx')
      .on(table.spaceId, table.slug)
      .where(sql`${table.deletedAt} is null`),
    index('page_workspace_id_idx').on(table.workspaceId),
    index('page_parent_id_idx').on(table.parentId),
  ],
);
