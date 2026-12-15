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

  it('descreve eventos em inglês quando o web pede', () => {
    expect(
      describeAudit(event('member.role_changed', 'Bia', { from: 'viewer', to: 'editor' }), 'en'),
    ).toBe('changed the role of Bia from Viewer to Editor');
    expect(describeAudit(event('page.created', 'Install', { parentTitle: 'Guide' }), 'en')).toBe(
      'created the page Install inside Guide',
    );
    expect(
      describeSystemAudit(
        event('session.finalized', 'Guide', { changed: true, editors: ['Ana', 'Bia', 'Caio'] }),
        'en',
      ),
    ).toBe(
      'The live session of Guide closed on its own when everyone left and saved the draft, edited by Ana, Bia and Caio',
    );
  });

  it('descreve a mudança de acesso do space (ADR 0025)', () => {
    const access = (restricted: boolean) =>
      event('space.updated', 'RH', { changes: ['access'], restricted, people: 2 });
    expect(describeAudit(access(true))).toBe('restringiu o acesso ao space RH');
    expect(describeAudit(access(false))).toBe('abriu o space RH para todo o workspace');
    expect(describeAudit(access(true), 'en')).toBe('restricted access to the space RH');
  });

  it('descreve o SSO (ADR 0026)', () => {
    expect(describeAudit(event('workspace.updated', 'empresa.com', { sso: 'added' }))).toBe(
      'configurou o login por SSO do domínio empresa.com',
    );
    expect(describeAudit(event('member.joined', 'Ana', { role: 'editor', via: 'sso' }), 'en')).toBe(
      'joined the workspace through SSO as Editor',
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
