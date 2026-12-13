import { describe, expect, it } from 'vitest';
import { outlineOf, SUMMARY_MAX } from './outline.ts';

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });
const heading = (level: number, value: string) => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});

describe('outlineOf', () => {
  it('pega o primeiro parágrafo com texto e todos os títulos', () => {
    const doc = {
      type: 'doc',
      content: [
        heading(1, 'Instalação'),
        { type: 'paragraph' },
        paragraph(
          text('Baixe o app '),
          { type: 'pageLink', attrs: { pageId: 'p2', label: 'Requisitos' } },
          text('.'),
        ),
        heading(2, 'Windows'),
        paragraph(text('Outro parágrafo.')),
        heading(3, '  '),
      ],
    };
    expect(outlineOf(doc)).toEqual({
      summary: 'Baixe o app Requisitos.',
      headings: [
        { level: 1, text: 'Instalação' },
        { level: 2, text: 'Windows' },
      ],
    });
  });

  it('ignora tabelas e código, acha parágrafo dentro de lista e corta o resumo longo', () => {
    const long = 'palavra '.repeat(60);
    const doc = {
      type: 'doc',
      content: [
        { type: 'codeBlock', content: [text('npm install')] },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [{ type: 'tableCell', content: [paragraph(text('célula'))] }],
            },
          ],
        },
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text(long))] }] },
      ],
    };
    const { summary } = outlineOf(doc);
    expect(summary.length).toBe(SUMMARY_MAX);
    expect(summary.startsWith('palavra palavra')).toBe(true);
    expect(summary.endsWith('…')).toBe(true);
  });

  it('documento vazio', () => {
    expect(outlineOf({ type: 'doc' })).toEqual({ summary: '', headings: [] });
  });
});
