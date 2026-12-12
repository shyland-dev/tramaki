import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  documentToYUpdate,
  parseDocument,
  toMarkdown,
  YDOC_FIELD,
  yUpdatesToDocument,
} from './index.ts';

const sample = parseDocument({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Portas' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Veja ', marks: [{ type: 'bold' }] },
        { type: 'pageLink', attrs: { pageId: 'p1', label: 'Deploy' } },
      ],
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: ['web', '8104'].map((text) => ({
            type: 'tableHeader',
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          })),
        },
      ],
    },
  ],
});

describe('Yjs ↔ documento', () => {
  it('ida e volta sem perder nada (marks, link entre páginas, tabela)', () => {
    const back = yUpdatesToDocument([documentToYUpdate(sample)]);
    expect(toMarkdown(back)).toBe(toMarkdown(sample));
  });

  it('juntar a mesma atualização duas vezes não duplica o conteúdo', () => {
    const update = documentToYUpdate(sample);
    expect(toMarkdown(yUpdatesToDocument([update, update]))).toBe(toMarkdown(sample));
  });

  it('edições de duas pessoas se juntam sem conflito', () => {
    const base = documentToYUpdate(sample);
    const edit = (text: string) => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, base);
      const paragraph = new Y.XmlElement('paragraph');
      paragraph.insert(0, [new Y.XmlText(text)]);
      const fragment = doc.getXmlFragment(YDOC_FIELD);
      fragment.insert(fragment.length, [paragraph]);
      return Y.encodeStateAsUpdate(doc);
    };
    const md = toMarkdown(yUpdatesToDocument([base, edit('Ana escreveu'), edit('Bia escreveu')]));
    expect(md).toContain('Ana escreveu');
    expect(md).toContain('Bia escreveu');
    expect(md).toContain('## Portas');
  });
});
