import { describe, expect, it } from 'vitest';
import { invitationState } from './invitations.controller.js';

describe('invitationState', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const later = new Date('2026-12-14T12:00:00Z');
  const earlier = new Date('2026-12-12T12:00:00Z');

  it('pendente dentro do prazo', () => {
    expect(invitationState('pending', later, now)).toBe('pending');
  });

  it('pendente vencido vira expired', () => {
    expect(invitationState('pending', earlier, now)).toBe('expired');
  });

  it('aceito, recusado ou cancelado vira closed', () => {
    for (const status of ['accepted', 'rejected', 'canceled']) {
      expect(invitationState(status, later, now)).toBe('closed');
    }
  });
});
