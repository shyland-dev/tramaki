import { describe, expect, it } from 'vitest';
import { attachmentIdOf } from '../attachment.ts';
import { collectAttachments } from './attachment.ts';
import { parseDocument } from './document.ts';
import { fromMarkdown } from './from-markdown.ts';
import { toMarkdown } from './markdown.ts';

const A = '11111111-2222-4333-8444-555555555555';
const B = '66666666-2222-4333-8444-555555555555';
const types = (markdown: string) => (fromMarkdown(markdown).content ?? []).map((node) => node.type);

describe('imagens e anexos (ADR 0033)', () => {
  it('só reconhece URL de anexo do Tramaki', () => {
    expect(attachmentIdOf(`/api/attachments/${A}`)).toBe(A);
    expect(attachmentIdOf(`https://wiki.test/api/attachments/${A}`)).toBe(A);
    expect(attachmentIdOf(`/api/attachments/${A}/x`)).toBeNull();
    expect(attachmentIdOf('https://site.com/logo.png')).toBeNull();
  });

  it('vai e volta do Markdown', () => {
    const doc = parseDocument({
      type: 'doc',
      content: [
        { type: 'image', attrs: { attachmentId: A, alt: 'Tela [nova]' } },
        { type: 'attachment', attrs: { attachmentId: B, name: 'Manual_v2.pdf' } },
      ],
    });
    const markdown = toMarkdown(doc);
    expect(markdown).toBe(
      `![Tela \\[nova\\]](/api/attachments/${A})\n\n[Manual\\_v2.pdf](/api/attachments/${B})\n`,
    );
    expect(fromMarkdown(markdown)).toEqual(doc);
    expect(collectAttachments(doc)).toEqual(
      new Map([
        [A, ''],
        [B, 'Manual_v2.pdf'],
      ]),
    );
  });

  it('imagem no meio do texto, na lista, no título e na célula vira bloco', () => {
    const image = `![x](/api/attachments/${A})`;
    expect(types(`antes ${image} depois`)).toEqual(['paragraph', 'image', 'paragraph']);
    expect(types(`# Título ${image}`)).toEqual(['heading', 'image']);
    const list = fromMarkdown(`- ${image}\n- b`);
    expect(list.content![0]!.content![0]!.content!.map((node) => node.type)).toEqual([
      'paragraph',
      'image',
    ]);
    expect(toMarkdown(fromMarkdown(`| a |\n| --- |\n| ${image} |`))).toContain(`| ${image} |`);
    expect(types(`\`\`\`\n${image}\n\`\`\``)).toEqual(['codeBlock']);
  });

  it('imagem de outro site vira link, e link no meio da frase continua link', () => {
    expect(toMarkdown(fromMarkdown('veja ![logo](https://site.com/l.png)!'))).toBe(
      'veja [logo](https://site.com/l.png)!\n',
    );
    expect(toMarkdown(fromMarkdown('![logo](./l.png)'))).toBe('logo\n');
    expect(types(`baixe [aqui](/api/attachments/${A})`)).toEqual(['paragraph']);
  });
});
