import { describe, expect, it } from 'vitest';
import { activityQuerySchema, auditCategory, describeAudit, describeSystemAudit } from './audit.ts';

const event = (
  action: Parameters<typeof describeAudit>[0]['action'],
  label: string,
  data = {},
) => ({
  action,
  target: { type: 'x', id: null, label },
  data,
});

describe('auditoria', () => {
  it('descreve eventos em pt-BR com papéis traduzidos', () => {
    expect(
      describeAudit(event('member.role_changed', 'Bia', { from: 'viewer', to: 'editor' })),
    ).toBe('mudou o papel de Bia de Leitor para Editor');
    expect(describeAudit(event('page.updated', 'Guia', { from: 'Rascunho' }))).toBe(
      'renomeou a página Rascunho para Guia',
    );
    expect(describeAudit(event('revision.created', 'Guia', { number: 3 }))).toBe(
      'salvou a revisão #3 de Guia',
    );
  });

  it('separa categorias e valida a consulta', () => {
    expect(auditCategory('invitation.created')).toBe('members');
    expect(auditCategory('revision.created')).toBe('revisions');
    expect(activityQuerySchema.parse({ limit: '20' })).toEqual({ category: 'all', limit: 20 });
    expect(activityQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
  });

  it('descreve eventos automáticos sem parecer uma pessoa (#136)', () => {
    expect(describeSystemAudit(event('session.finalized', 'Guia', { changed: false }))).toBe(
      'A sessão ao vivo de Guia fechou sozinha quando todos saíram, sem mudanças',
    );
    expect(
      describeSystemAudit(event('session.finalized', 'Guia', { changed: true, editors: ['Ana'] })),
    ).toBe(
      'A sessão ao vivo de Guia fechou sozinha quando todos saíram e salvou o rascunho, editado por Ana',
    );
    expect(describeSystemAudit(event('page.created', 'Guia'))).toBe(
      'O sistema criou a página Guia',
    );
  });
});
