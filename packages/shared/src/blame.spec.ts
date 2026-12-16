import { describe, expect, it } from 'vitest';
import {
  EMPTY_TEXT,
  LEAF_CHAR,
  UNKNOWN_STAMP,
  blameCovers,
  blameStamp,
  carryBlame,
  wholeBlame,
  type Blame,
  type BlameStamp,
  type DocumentText,
} from './blame.ts';

const at = new Date('2026-12-16T10:20:42Z');
const who = (id: string, when = at): BlameStamp => blameStamp({ type: 'user', id, name: id }, when);
const text = (value: string, leaves: string[] = []): DocumentText => ({ text: value, leaves });
const ana = who('ana');
const bia = who('bia');

/** Lê a autoria como "ana:texto|bia:texto". */
function read(blame: Blame, { text: value }: DocumentText): string {
  const out: string[] = [];
  let pos = 0;
  for (let i = 0; i < blame.runs.length; i += 2) {
    const stamp = blame.stamps[blame.runs[i + 1]!]!;
    out.push(`${stamp.id ?? '?'}:${value.slice(pos, (pos += blame.runs[i]!))}`);
  }
  return out.join('|');
}

function edit(before: string, after: string, author = bia): string {
  const a = text(before);
  const b = text(after);
  const blame = carryBlame({ text: a, blame: wholeBlame(a, ana) }, b, () => author);
  expect(blameCovers(blame, b)).toBe(true);
  return read(blame, b);
}

describe('carryBlame', () => {
  it('palavra trocada é de quem trocou; o resto continua de quem era', () => {
    expect(edit('A porta é 80 hoje.\n', 'A porta é 443 hoje.\n')).toBe(
      'ana:A porta é |bia:443|ana: hoje.\n',
    );
  });

  it('mudar letras muda a palavra inteira, com acento', () => {
    expect(edit('uma ação só', 'uma ações só')).toBe('ana:uma |bia:ações|ana: só');
  });

  it('texto novo no começo, no fim e num documento vazio', () => {
    expect(edit('meio', 'antes meio')).toBe('bia:antes |ana:meio');
    expect(edit('meio', 'meio depois')).toBe('ana:meio|bia: depois');
    const b = text('novo\n');
    const blame = carryBlame({ text: EMPTY_TEXT, blame: { stamps: [], runs: [] } }, b, () => bia);
    expect(read(blame, b)).toBe('bia:novo\n');
  });

  it('apagar não passa o texto vizinho para quem apagou', () => {
    expect(edit('um dois três', 'um três')).toBe('ana:um três');
    expect(edit('um dois', '')).toBe('');
  });

  it('frase reescrita não fica salpicada com os espaços da antiga', () => {
    expect(edit('casa azul grande.\n', 'prédio verde pequeno.\n')).toBe(
      'bia:prédio verde pequeno|ana:.\n',
    );
  });

  it('mover um parágrafo guarda o autor do que ficou no lugar', () => {
    expect(edit('um\ndois\ntrês\n', 'dois\ntrês\num\n')).toBe('ana:dois\ntrês|bia:\num|ana:\n');
  });

  it('trocar uma menção por outra conta como edição', () => {
    const a = text(`oi ${LEAF_CHAR}!`, ['p1']);
    const b = text(`oi ${LEAF_CHAR}!`, ['p2']);
    const same = carryBlame({ text: a, blame: wholeBlame(a, ana) }, a, () => bia);
    const changed = carryBlame({ text: a, blame: wholeBlame(a, ana) }, b, () => bia);
    expect(read(same, a)).toBe(`ana:oi ${LEAF_CHAR}!`);
    expect(read(changed, b)).toBe(`ana:oi |bia:${LEAF_CHAR}|ana:!`);
  });

  it('edições em sequência somam autores e juntam o mesmo minuto num trecho só', () => {
    const a = text('a b c d');
    const b = text('a X c d');
    const c = text('a X Y d');
    let blame = carryBlame({ text: a, blame: wholeBlame(a, ana) }, b, () => bia);
    blame = carryBlame({ text: b, blame }, c, () => who('bia', new Date('2026-12-16T10:20:59Z')));
    expect(read(blame, c)).toBe('ana:a |bia:X|ana: |bia:Y|ana: d');
    expect(blame.stamps).toHaveLength(2);
    expect(blame.stamps[1]!.at).toBe('2026-12-16T10:20:00.000Z');
  });

  it('autoria que não cobre o texto vira "não se sabe", nunca o trecho errado', () => {
    const a = text('um dois');
    const broken: Blame = { stamps: [ana], runs: [3, 0] };
    const b = text('um dois três');
    expect(
      read(
        carryBlame({ text: a, blame: broken }, b, () => bia),
        b,
      ),
    ).toBe('?:um dois|bia: três');
    expect(blameCovers({ stamps: [], runs: [7, 0] }, a)).toBe(false);
    expect(blameCovers(wholeBlame(a, UNKNOWN_STAMP), a)).toBe(true);
  });

  it('documento grande: edição pequena é rápida e reescrita total tem custo limitado', () => {
    const words = Array.from({ length: 120_000 }, (_, i) => `palavra${i}`);
    const a = text(words.join(' '));
    words[60_000] = 'nova';
    const b = text(words.join(' '));
    let start = performance.now();
    const blame = carryBlame({ text: a, blame: wholeBlame(a, ana) }, b, () => bia);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(blame.runs).toHaveLength(6);
    const c = text(words.map((word) => word.split('').reverse().join('')).join(' '));
    start = performance.now();
    expect(
      blameCovers(
        carryBlame({ text: b, blame }, c, () => bia),
        c,
      ),
    ).toBe(true);
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('o nome da pessoa não fica gravado; o do agente fica', () => {
    expect(ana.name).toBe('');
    expect(blameStamp({ type: 'agent', id: 'ana', name: 'Claude (por Ana)' }, at).name).toBe(
      'Claude (por Ana)',
    );
  });
});
