import { describe, expect, it } from 'vitest';
import { ASSIGNABLE_ROLES, can, PERMISSIONS, permissionsOf, ROLES } from './roles.ts';

// Matriz da ARCHITECTURE.md (seção 2). Mudança aqui é mudança de regra de domínio.
const EXPECTED: Record<string, string[]> = {
  viewer: ['production:read', 'staging:read'],
  editor: ['production:read', 'staging:read', 'staging:write', 'session:open', 'promotion:request'],
  reviewer: [
    'production:read',
    'staging:read',
    'staging:write',
    'session:open',
    'promotion:request',
    'promotion:approve',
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
    expect(can(undefined, 'staging:read')).toBe(false);
    expect(permissionsOf('member')).toEqual([]);
  });

  it('owner não é atribuível por convite ou troca de papel', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('owner');
  });
});
