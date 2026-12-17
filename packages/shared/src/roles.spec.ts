import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_ROLES,
  can,
  PERMISSIONS,
  permissionsOf,
  RESTRICTABLE_ROLES,
  rolePermissionSchema,
  ROLES,
} from './roles.ts';

// Matriz da ARCHITECTURE.md (seção 2). Mudança aqui é mudança de regra de domínio.
const EXPECTED: Record<string, string[]> = {
  viewer: ['production:read', 'staging:read'],
  editor: [
    'production:read',
    'staging:read',
    'staging:write',
    'session:open',
    'space:create',
    'page:delete',
    'promotion:request',
  ],
  reviewer: [
    'production:read',
    'staging:read',
    'staging:write',
    'session:open',
    'space:create',
    'page:delete',
    'promotion:request',
    'promotion:approve',
    'promotion:approve-own',
  ],
  admin: [...PERMISSIONS],
  owner: [...PERMISSIONS],
};

describe('permissões por papel', () => {
  it.each(ROLES)('%s tem exatamente as permissões da matriz', (role) => {
    expect(permissionsOf(role)).toEqual(EXPECTED[role]);
  });

  it('só reviewer, admin e owner aprovam promoção', () => {
    expect(ROLES.filter((role) => can(role, 'promotion:approve'))).toEqual([
      'reviewer',
      'admin',
      'owner',
    ]);
  });

  it('papel desconhecido ou ausente não pode nada', () => {
    expect(can('agent', 'production:read')).toBe(false);
    expect(can(undefined, 'production:read')).toBe(false);
    expect(permissionsOf('member')).toEqual([]);
  });

  it('owner não é atribuível por convite ou troca de papel', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('owner');
  });

  it('o workspace só tira permissões, e só as ajustáveis do papel (ADR 0031)', () => {
    expect(permissionsOf('editor', ['page:delete'])).toEqual(
      EXPECTED['editor']!.filter((permission) => permission !== 'page:delete'),
    );
    // Restrição inválida no banco não muda nada: admin e dono são fixos, e aprovar não sai.
    for (const role of ROLES)
      expect(permissionsOf(role, ['promotion:approve', 'production:read'])).toEqual(EXPECTED[role]);
    expect(permissionsOf('admin', [...PERMISSIONS])).toEqual(EXPECTED['admin']);
    expect(permissionsOf('viewer', ['page:delete'])).toEqual(EXPECTED['viewer']);
  });

  it('recusa mudar permissão fora da lista do papel', () => {
    const valid = (role: string, permission: string) =>
      rolePermissionSchema.safeParse({ role, permission, allowed: false }).success;
    expect(valid('viewer', 'staging:read')).toBe(true);
    expect(valid('viewer', 'promotion:approve')).toBe(false);
    expect(valid('editor', 'staging:write')).toBe(false);
    expect(valid('admin', 'page:delete')).toBe(false);
    expect(RESTRICTABLE_ROLES).not.toContain('admin');
  });
});
