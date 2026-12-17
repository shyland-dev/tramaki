import { describe, expect, it } from 'vitest';
import { publicDocument } from './public-document.ts';

describe('publicDocument', () => {
  it('tira os ids de páginas e pessoas e mantém o texto', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Veja ' },
            {
              type: 'pageLink',
              attrs: { pageId: 'p1', label: 'Deploy' },
              marks: [{ type: 'bold' }],
            },
            { type: 'mention', attrs: { userId: 'u1', label: 'Ana' } },
            { type: 'pageLink', attrs: { pageId: 'p2', label: '' } },
          ],
        },
        { type: 'image', attrs: { attachmentId: 'a1' } },
      ],
    };
    const result = publicDocument(doc);
    expect(result.content?.[0]?.content).toEqual([
      { type: 'text', text: 'Veja ' },
      { type: 'text', text: 'Deploy', marks: [{ type: 'bold' }] },
      { type: 'mention', attrs: { userId: null, label: 'Ana' } },
      { type: 'text', text: 'Página' },
    ]);
    expect(result.content?.[1]).toEqual(doc.content[1]);
    expect(JSON.stringify(result)).not.toMatch(/p1|p2|u1/);
  });
});
