import { describe, expect, it } from 'vitest';
import {
  collectPageLinks,
  EMPTY_DOCUMENT,
  parseDocument,
  toMarkdown,
  withPageLinkLabels,
  pageTitleResolver,
  withTitleLinks,
} from './index.ts';

const text = (value: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({
  type: 'text',
  text: value,
  ...(marks && { marks }),
});
const p = (...content: object[]) => ({ type: 'paragraph', content });
const doc = (...content: object[]) => ({ type: 'doc', content });

describe('parseDocument', () => {
  it('aceita um documento válido e normaliza', () => {
    expect(parseDocument(EMPTY_DOCUMENT).type).toBe('doc');
    const parsed = parseDocument(doc(p(text('Olá'))));
    expect(parsed.content?.[0]?.content?.[0]?.text).toBe('Olá');
  });

  it('recusa nó desconhecido, mark desconhecido e estrutura inválida', () => {
    expect(() => parseDocument(doc({ type: 'iframe' }))).toThrow();
    expect(() => parseDocument(doc(p(text('x', [{ type: 'underline' }]))))).toThrow();
    expect(() => parseDocument(doc(text('solto')))).toThrow();
    expect(() => parseDocument({ type: 'paragraph' })).toThrow();
  });
});

describe('toMarkdown', () => {
  it('converte blocos e marks', () => {
    const md = toMarkdown(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [text('Instalação')] },
        p(
          text('Use '),
          text('docker', [{ type: 'code' }]),
          text(' e '),
          text('leia', [{ type: 'bold' }]),
          text(' o '),
          text('guia', [{ type: 'link', attrs: { href: 'https://tramaki.com/docs' } }]),
          text('. '),
          text('velho', [{ type: 'strike' }]),
          text(' '),
          text('novo', [{ type: 'italic' }]),
        ),
        { type: 'horizontalRule' },
        { type: 'codeBlock', attrs: { language: 'zsh' }, content: [text('pnpm dev')] },
      ),
    );
    expect(md).toBe(
      '## Instalação\n\nUse `docker` e **leia** o [guia](https://tramaki.com/docs). ~~velho~~ *novo*\n\n---\n\n```zsh\npnpm dev\n```\n',
    );
  });

  it('converte listas aninhadas e citações', () => {
    const item = (...content: object[]) => ({ type: 'listItem', content });
    const md = toMarkdown(
      doc(
        {
          type: 'bulletList',
          content: [
            item(p(text('Um'))),
            item(p(text('Dois')), {
              type: 'orderedList',
              attrs: { start: 3 },
              content: [item(p(text('Três'))), item(p(text('Quatro')))],
            }),
          ],
        },
        { type: 'blockquote', content: [p(text('Citação')), p(text('Segunda'))] },
      ),
    );
    expect(md).toBe('- Um\n- Dois\n  3. Três\n  4. Quatro\n\n> Citação\n>\n> Segunda\n');
  });

  it('escapa texto que viraria formatação', () => {
    expect(toMarkdown(doc(p(text('# não é título *nem* negrito_'))))).toBe(
      '\\# não é título \\*nem\\* negrito\\_\n',
    );
    expect(toMarkdown(EMPTY_DOCUMENT)).toBe('\n');
  });

  it('quebra de linha vira barra invertida', () => {
    expect(toMarkdown(doc(p(text('a'), { type: 'hardBreak' }, text('b'))))).toBe('a\\\nb\n');
  });

  it('converte tabelas em GFM com cabeçalho, | escapado e quebras como <br>', () => {
    const text = (value: string) => ({ type: 'text', text: value });
    const cell = (type: string, ...content: object[]) => ({
      type,
      content: [{ type: 'paragraph', content }],
    });
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [cell('tableHeader', text('Nome')), cell('tableHeader', text('Uso'))],
            },
            {
              type: 'tableRow',
              content: [
                cell('tableCell', text('a|b')),
                cell('tableCell', text('linha 1'), { type: 'hardBreak' }, text('linha 2')),
              ],
            },
          ],
        },
      ],
    };
    const parsed = parseDocument(doc);
    expect(toMarkdown(parsed)).toBe(
      '| Nome | Uso |\n| --- | --- |\n| a\\|b | linha 1<br>linha 2 |\n',
    );
  });
});

describe('pageLink', () => {
  const link = (pageId: string, label: string) => ({ type: 'pageLink', attrs: { pageId, label } });
  const sample = doc(
    p(text('Veja '), link('a', 'Guia [beta]'), text(' e '), link('b', 'Deploy')),
    p(link('a', 'Guia [beta]')),
  );

  it('vira [[Título]] no Markdown, com ] escapado', () => {
    expect(toMarkdown(parseDocument(sample))).toBe(
      'Veja [[Guia [beta\\]]] e [[Deploy]]\n\n[[Guia [beta\\]]]\n',
    );
  });

  it('coleta os ids sem repetir e troca o rótulo pelo título atual', () => {
    expect(collectPageLinks(sample)).toEqual(['a', 'b']);
    const renamed = withPageLinkLabels(sample, new Map([['b', 'Publicação']]));
    expect(toMarkdown(renamed)).toContain('[[Publicação]]');
    expect(collectPageLinks(renamed)).toEqual(['a', 'b']);
  });

  it('liga [[Título]] que ficou como texto, menos em código', () => {
    const code = { type: 'text', text: '[[Guia]]', marks: [{ type: 'code' }] };
    const block = { type: 'codeBlock', content: [text('[[Guia]]')] };
    const linked = withTitleLinks(
      doc(p(text('Veja [[guia]] e [[Nada]]. '), code), block),
      (title) => (title === 'guia' ? 'a' : null),
    );
    expect(linked).toEqual(
      doc(p(text('Veja '), link('a', 'guia'), text(' e [[Nada]]. '), code), block),
    );
  });

  it('título repetido: vale o do mesmo space; sem ele, é ambíguo', () => {
    const resolve = pageTitleResolver([
      { id: 'a', title: 'Guia', spaceId: 's1' },
      { id: 'b', title: 'guia', spaceId: 's2' },
      { id: 'c', title: 'Deploy', spaceId: 's2' },
    ]);
    expect(resolve('GUIA', 's2')).toBe('b');
    expect(resolve('Guia', 's3')).toBeNull();
    expect(resolve('deploy', 's1')).toBe('c');
    expect(resolve('Outra', 's1')).toBeNull();
  });
});
