import type { InvitationPreview } from '@tramaki/shared';
import { inviteView } from './invite';

const pending: InvitationPreview = {
  id: 'i1',
  workspaceName: 'Docs',
  workspaceSlug: 'docs',
  email: 'Bia@example.com',
  role: 'editor',
  inviterName: 'Ana',
  accountExists: false,
  state: 'pending',
};

describe('inviteView', () => {
  it('carregando e convite não encontrado', () => {
    expect(inviteView(undefined, null)).toBe('loading');
    expect(inviteView(null, null)).toBe('missing');
  });

  it('expirado ou fechado vale mesmo com sessão', () => {
    expect(inviteView({ ...pending, state: 'expired' }, 'bia@example.com')).toBe('expired');
    expect(inviteView({ ...pending, state: 'closed' }, null)).toBe('closed');
  });

  it('sem sessão sugere cadastro ou login', () => {
    expect(inviteView(pending, null)).toBe('guest');
  });

  it('com sessão: aceita se o email bate (sem diferenciar maiúsculas)', () => {
    expect(inviteView(pending, 'bia@example.com')).toBe('ready');
    expect(inviteView(pending, 'outra@example.com')).toBe('other-account');
  });
});
