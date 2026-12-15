import { matchPeople } from './mentions';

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
});
