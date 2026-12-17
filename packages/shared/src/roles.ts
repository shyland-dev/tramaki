// Papéis de um membro no workspace e o que cada um pode fazer (ARCHITECTURE.md, seção 2).
// Fonte única: o server checa com can() e o web usa para mostrar ou esconder ações.

import { z } from 'zod';
import type { Locale } from './locale.ts';

export const ROLES = ['viewer', 'editor', 'reviewer', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'production:read',
  'staging:read',
  'staging:write',
  'session:open',
  'space:create',
  'page:delete',
  'promotion:request',
  'promotion:approve',
  'promotion:approve-own',
  'members:manage',
  'workspace:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const VIEWER: Permission[] = ['production:read', 'staging:read'];
const EDITOR: Permission[] = [
  ...VIEWER,
  'staging:write',
  'session:open',
  'space:create',
  'page:delete',
  'promotion:request',
];
const REVIEWER: Permission[] = [...EDITOR, 'promotion:approve', 'promotion:approve-own'];
const ADMIN: Permission[] = [...REVIEWER, 'members:manage', 'workspace:manage'];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  viewer: new Set(VIEWER),
  editor: new Set(EDITOR),
  reviewer: new Set(REVIEWER),
  admin: new Set(ADMIN),
  owner: new Set(ADMIN),
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * O que os admins podem tirar de cada papel no workspace (ADR 0031). Só dá para tirar: nenhum papel
 * ganha mais do que a matriz dá, e o que sustenta as regras do produto (aprovar, gerenciar) fica de
 * fora. Admin e dono são fixos, para ninguém se trancar do lado de fora.
 */
export const RESTRICTABLE = {
  viewer: ['staging:read'],
  editor: ['space:create', 'page:delete', 'promotion:request'],
  reviewer: ['space:create', 'page:delete', 'promotion:request', 'promotion:approve-own'],
} as const satisfies Partial<Record<Role, readonly Permission[]>>;
export type RestrictableRole = keyof typeof RESTRICTABLE;
export type RestrictablePermission = (typeof RESTRICTABLE)[RestrictableRole][number];
export const RESTRICTABLE_ROLES = [
  'viewer',
  'editor',
  'reviewer',
] as const satisfies readonly RestrictableRole[];

/** Permissões iguais em todo workspace: só elas podem ser checadas sem olhar as restrições. */
export type FixedPermission = Exclude<Permission, RestrictablePermission>;

export function isRestrictable(role: string, permission: string): boolean {
  const list = (RESTRICTABLE as Record<string, readonly string[]>)[role];
  return list?.includes(permission) ?? false;
}

/**
 * Permissão fixa do papel. As que o workspace pode tirar não compilam aqui: use as permissões
 * efetivas (`permissionsOf` com as restrições). Um papel desconhecido não pode nada.
 */
export function can(role: string | null | undefined, permission: FixedPermission): boolean {
  return isRole(role) && MATRIX[role].has(permission);
}

/** Permissões do papel, menos o que o workspace tirou dele. Restrição fora da lista é ignorada. */
export function permissionsOf(
  role: string | null | undefined,
  restrictions: readonly string[] = [],
): Permission[] {
  if (!isRole(role)) return [];
  return PERMISSIONS.filter(
    (permission) =>
      MATRIX[role].has(permission) &&
      !(restrictions.includes(permission) && isRestrictable(role, permission)),
  );
}

/** Resposta de GET /api/workspaces/:workspaceId/roles: o que foi tirado de cada papel. */
export type RoleRestrictions = Record<RestrictableRole, RestrictablePermission[]>;

/** Corpo de PUT /api/workspaces/:workspaceId/roles: liga ou desliga uma permissão de um papel. */
export const rolePermissionSchema = z
  .object({ role: z.enum(RESTRICTABLE_ROLES), permission: z.string(), allowed: z.boolean() })
  .refine((input) => isRestrictable(input.role, input.permission), {
    message: 'Esta permissão não pode ser mudada neste papel.',
    path: ['permission'],
  })
  .transform((input) => ({ ...input, permission: input.permission as RestrictablePermission }));

/** Papéis que podem ser dados por convite ou troca de papel (owner só pelo próprio owner, fora do MVP). */
export const ASSIGNABLE_ROLES = [
  'viewer',
  'editor',
  'reviewer',
  'admin',
] as const satisfies readonly Role[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const ROLE_LABELS_BY_LOCALE: Record<Locale, Record<Role, string>> = {
  'pt-BR': {
    viewer: 'Leitor',
    editor: 'Editor',
    reviewer: 'Revisor',
    admin: 'Admin',
    owner: 'Dono',
  },
  en: {
    viewer: 'Viewer',
    editor: 'Editor',
    reviewer: 'Reviewer',
    admin: 'Admin',
    owner: 'Owner',
  },
};

/** O que cada permissão ajustável faz, para a tela e a atividade. */
export const PERMISSION_LABELS_BY_LOCALE: Record<Locale, Record<RestrictablePermission, string>> = {
  'pt-BR': {
    'staging:read': 'Ver rascunhos',
    'space:create': 'Criar spaces',
    'page:delete': 'Excluir páginas',
    'promotion:request': 'Pedir publicação',
    'promotion:approve-own': 'Aprovar o próprio pedido',
  },
  en: {
    'staging:read': 'See drafts',
    'space:create': 'Create spaces',
    'page:delete': 'Delete pages',
    'promotion:request': 'Request publication',
    'promotion:approve-own': 'Approve their own request',
  },
};

/** Nomes em pt-BR (server, MCP e o padrão das frases da atividade). */
export const ROLE_LABELS = ROLE_LABELS_BY_LOCALE['pt-BR'];
