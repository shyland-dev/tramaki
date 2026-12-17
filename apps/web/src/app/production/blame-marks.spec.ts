import { Node } from '@tiptap/pm/model';
import type { BlameStamp, BlameView } from '@tramaki/shared';
import { blameBlocks, documentText, editorSchema } from '@tramaki/shared/editor';
import { blameAuthors, blameLines } from './blame-marks';

const user = (id: string, at = '2026-12-16T10:00:00.000Z'): BlameStamp => ({
  type: 'user',
  id,
  name: id,
  at,
});
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const view = (stamps: BlameStamp[], runs: number[], content: object[] = []): BlameView => ({
  content: { type: 'doc', content },
  revisionNumber: null,
  stamps,
  runs,
});

describe('blameAuthors', () => {
  it('soma os trechos da mesma pessoa e ordena por quanto escreveu', () => {
    const later = user('ana', '2026-12-16T11:00:00.000Z');
    const authors = blameAuthors(view([user('bia'), user('ana'), later], [3, 0, 4, 1, 3, 2]));
    expect(authors.map((author) => [author.id, author.share])).toEqual([
      ['ana', 0.7],
      ['bia', 0.3],
    ]);
  });

  it('a atualização ao vivo não troca a cor de quem já estava na tela', () => {
    const before = blameAuthors(view([user('ana'), user('bia')], [5, 0, 5, 1]));
    const after = blameAuthors(
      view([user('caio'), user('bia'), user('ana')], [9, 0, 5, 1, 1, 2]),
      before,
    );
    const color = (list: typeof before, id: string) => list.find((a) => a.id === id)!.color;
    expect(color(after, 'ana')).toBe(color(before, 'ana'));
    expect(color(after, 'bia')).toBe(color(before, 'bia'));
    expect(new Set(after.map((author) => author.color)).size).toBe(3);
  });

  it('o agente de uma pessoa é outro autor; sem registro e do nono em diante a cor é neutra', () => {
    const agent: BlameStamp = { type: 'agent', id: 'ana', name: 'Claude (por Ana)', at: null };
    const unknown: BlameStamp = { type: 'unknown', id: null, name: '', at: null };
    const people = Array.from({ length: 9 }, (_, i) => user(`p${i}`));
    expect(blameAuthors(view([user('ana'), agent], [1, 0, 1, 1]))).toHaveLength(2);
    expect(blameAuthors(view([unknown], [4, 0]))[0]!.color).toContain('muted');
    const all = blameAuthors(
      view(
        people,
        people.flatMap((_, i) => [1, i]),
      ),
    );
    expect(all.filter((author) => author.color.includes('muted'))).toHaveLength(1);
  });
});

describe('blameLines', () => {
  const row = (...texts: string[]) => ({
    type: 'tableRow',
    content: texts.map((text) => ({ type: 'tableCell', content: [p(text)] })),
  });
  const content = [p('um'), p('dois'), { type: 'table', content: [row('a', 'b'), row('c', 'd')] }];
  const doc = Node.fromJSON(editorSchema(), { type: 'doc', content });
  const total = documentText({ type: 'doc', content }).text.length;

  it('blocos seguidos do mesmo autor no mesmo minuto viram uma linha só', () => {
    const blame = view([user('ana')], [total, 0]);
    expect(blameLines(doc, blameBlocks(doc, blame))).toHaveLength(1);
  });

  it('linha de tabela é uma só na margem, com a edição mais recente e quantos mais', () => {
    // "um\ndois\na\n" da Ana, "b\n" da Bia mais tarde, "c\nd\n" da Ana.
    const later = user('bia', '2026-12-16T12:00:00.000Z');
    const blame = view([user('ana'), later], [10, 0, 2, 1, 4, 0]);
    const lines = blameLines(doc, blameBlocks(doc, blame));
    expect(lines.map((line) => [line.latest.id, line.others])).toEqual([
      ['ana', 0],
      ['bia', 1],
      ['ana', 0],
    ]);
    expect(doc.nodeAt(lines[1]!.pos)!.type.name).toBe('tableRow');
  });
});
