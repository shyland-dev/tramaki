// Papéis de um membro no workspace e o que cada um pode fazer (ARCHITECTURE.md, seção 2).
// Fonte única: o server checa com can() e o web usa para mostrar ou esconder ações.

import type { Locale } from './locale.ts';

export const ROLES = ['viewer', 'editor', 'reviewer', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'production:read',
  'staging:read',
  'staging:write',
  'session:open',
  'promotion:request',
  'promotion:approve',
  'members:manage',
  'workspace:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const VIEWER: Permission[] = ['production:read', 'staging:read'];
const EDITOR: Permission[] = [...VIEWER, 'staging:write', 'session:open', 'promotion:request'];
const REVIEWER: Permission[] = [...EDITOR, 'promotion:approve'];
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

/** Um papel desconhecido não pode nada. */
export function can(role: string | null | undefined, permission: Permission): boolean {
  return isRole(role) && MATRIX[role].has(permission);
}

export function permissionsOf(role: string | null | undefined): Permission[] {
  return isRole(role) ? PERMISSIONS.filter((permission) => MATRIX[role].has(permission)) : [];
}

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

/** Nomes em pt-BR (server, MCP e o padrão das frases da atividade). */
export const ROLE_LABELS = ROLE_LABELS_BY_LOCALE['pt-BR'];
