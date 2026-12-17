import { Node } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LEAF_CHAR, carryBlame, wholeBlame, type BlameStamp } from '../blame.ts';
import {
  TextPositions,
  YTextOrigins,
  blameBlocks,
  documentText,
  documentToYUpdate,
  editorSchema,
  yUpdatesToDocument,
} from './index.ts';

/** Todos os tipos de bloco e de nó sem texto. */
const p = (...content: object[]) => ({ type: 'paragraph', content });
const t = (text: string, marks?: object[]) => ({ type: 'text', text, ...(marks && { marks }) });

const fixture = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [t('Portas')] },
    p(
      t('Veja ', [{ type: 'bold' }]),
      { type: 'pageLink', attrs: { pageId: 'p1', label: 'Deploy' } },
      t(' e '),
      { type: 'mention', attrs: { userId: 'u1', label: 'Ana' } },
    ),
    p(t('linha'), { type: 'hardBreak' }, t('outra')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('item'))] }] },
    {
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('célula'))] }] }],
    },
    { type: 'codeBlock', content: [t('a\nb')] },
    { type: 'horizontalRule' },
    { type: 'paragraph' },
  ],
};

const stamp = (id: string): BlameStamp => ({ type: 'user', id, name: '', at: null });

describe('texto corrido da autoria', () => {
  it('uma posição por caractere, nó sem texto e fim de bloco', () => {
    const { text, leaves } = documentText(fixture);
    expect(text).toBe(
      `Portas\nVeja ${LEAF_CHAR} e ${LEAF_CHAR}\nlinha${LEAF_CHAR}outra\nitem\ncélula\na\nb\n${LEAF_CHAR}\n`,
    );
    expect(leaves[0]).toContain('p1');
    expect(leaves[0]).not.toContain('Deploy');
  });

  it('o documento Yjs tem exatamente as mesmas posições, com o item de origem', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, documentToYUpdate(fixture));
    const origins = new YTextOrigins(doc);
    const { text } = documentText(yUpdatesToDocument([Y.encodeStateAsUpdate(doc)]));
    expect(origins.length).toBe(text.length);
    expect([...origins.between(0, text.length)]).toHaveLength(text.length);
    expect([...origins.between(3, 5)]).toHaveLength(2);
  });

  it('devolve os trechos nas posições do editor, bloco a bloco', () => {
    const before = documentText(fixture);
    const changed = JSON.parse(
      JSON.stringify(fixture).replace('célula', 'tabela').replace('Veja ', 'Leia '),
    );
    const after = documentText(changed);
    const blame = carryBlame({ text: before, blame: wholeBlame(before, stamp('ana')) }, after, () =>
      stamp('bia'),
    );
    const doc = Node.fromJSON(editorSchema(), changed);
    const blocks = blameBlocks(doc, blame);
    const bia = blocks.flatMap((block) =>
      block.ranges
        .filter((range) => range.stamp.id === 'bia')
        .map((range) => doc.textBetween(range.from, range.to)),
    );
    expect(bia).toEqual(['Leia', 'tabela']);
    for (const block of blocks) expect(doc.nodeAt(block.from)!.isBlock).toBe(true);
    // O parágrafo vazio não entra: não há o que creditar.
    expect(blocks).toHaveLength(7);
  });

  it('vai e volta entre o texto corrido e as posições do editor', () => {
    const doc = Node.fromJSON(editorSchema(), fixture);
    const positions = new TextPositions(doc);
    expect(positions.text).toBe(documentText(fixture).text);
    for (const word of ['Portas', 'linha', 'célula', 'b']) {
      const from = positions.text.lastIndexOf(word);
      const range = positions.range(from, from + word.length);
      expect(doc.textBetween(range.from, range.to)).toBe(word);
      expect(positions.offsetAt(range.from)).toBe(from);
      expect(positions.offsetAt(range.to)).toBe(from + word.length);
    }
    expect(positions.offsetAt(doc.content.size)).toBe(positions.text.length);
  });
});
