import { matchPeople, mentionTargets } from './mentions';

describe('matchPeople', () => {
  const people = [
    { id: '1', name: 'Ana Souza' },
    { id: '2', name: 'Júlia Anastácio' },
    { id: '3', name: 'Susana Reis' },
  ];
  const names = (query: string) => matchPeople(people, query).map((person) => person.name);

  it('acha pelo começo do nome ou do sobrenome, sem acentos', () => {
    expect(names('ana')).toEqual(['Ana Souza', 'Júlia Anastácio']);
    expect(names('JULIA')).toEqual(['Júlia Anastácio']);
    expect(names('')).toHaveLength(3);
    expect(names('zeca')).toEqual([]);
  });

  it('os grupos vêm depois das pessoas, no idioma da tela', () => {
    const notes = { all: 'x', admins: 'y', reviewers: 'z' };
    expect(matchPeople(mentionTargets(people, 'pt-BR', notes), 'to')).toEqual([
      { id: 'group:all', name: 'todos', note: 'x' },
    ]);
    expect(mentionTargets(people, 'en', notes).map((item) => item.name)).toEqual([
      ...people.map((person) => person.name),
      'everyone',
      'admins',
      'reviewers',
    ]);
  });
});
