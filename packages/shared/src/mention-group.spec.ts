import { describe, expect, it } from 'vitest';
import {
  inMentionGroup,
  mentionedIn,
  mentionGroupId,
  mentionGroupNamed,
  mentionGroupOf,
  splitMentions,
} from './mention-group.ts';

describe('menções em grupo', () => {
  it('reconhece o grupo pelo id e pelo nome nos dois idiomas', () => {
    expect(mentionGroupOf(mentionGroupId('admins'))).toBe('admins');
    expect(mentionGroupOf('usuario-1')).toBeNull();
    expect(mentionGroupNamed('Todos')).toBe('all');
    expect(mentionGroupNamed('reviewers')).toBe('reviewers');
    expect(mentionGroupNamed('Bia')).toBeNull();
  });

  it('admins inclui o dono; revisores são os que aprovam', () => {
    const roles = ['viewer', 'editor', 'reviewer', 'admin', 'owner'];
    expect(roles.filter((role) => inMentionGroup(role, 'all'))).toEqual(roles);
    expect(roles.filter((role) => inMentionGroup(role, 'admins'))).toEqual(['admin', 'owner']);
    expect(roles.filter((role) => inMentionGroup(role, 'reviewers'))).toEqual([
      'reviewer',
      'admin',
      'owner',
    ]);
  });

  it('separa o texto das menções, com colchetes escapados', () => {
    expect(splitMentions('Oi @[Bia \\[SP\\]], veja')).toEqual([
      { text: 'Oi ', mention: false },
      { text: 'Bia [SP]', mention: true },
      { text: ', veja', mention: false },
    ]);
    expect(splitMentions('a@b.com')).toEqual([{ text: 'a@b.com', mention: false }]);
  });

  it('acha quem foi citado num comentário; nome repetido não avisa ninguém', () => {
    const people = [
      { userId: 'a', name: 'Ana', role: 'owner' },
      { userId: 'b', name: 'Bia', role: 'editor' },
      { userId: 'c1', name: 'Caio', role: 'editor' },
      { userId: 'c2', name: 'Caio', role: 'viewer' },
    ];
    expect([...mentionedIn('@[bia] e @[Caio]', people)]).toEqual(['b']);
    expect([...mentionedIn('@[admins]', people)]).toEqual(['a']);
    expect(mentionedIn('@[everyone]', people).size).toBe(4);
    expect(mentionedIn('@Bia sem colchetes', people).size).toBe(0);
  });
});
