import { describe, expect, it } from 'vitest';
import { fromMarkdown } from './from-markdown.ts';
import { toMarkdown } from './markdown.ts';
import { LOCALES } from '../locale.ts';
import { builtinTemplateMarkdown, builtinTemplates } from '../page-template.ts';
import { countTasksWith } from './task-list.ts';

describe('fromMarkdown', () => {
  it('volta ao mesmo Markdown nos nós do editor', () => {
    const markdown = [
      '# Título',
      'Texto **negrito**, *itálico*, ~~riscado~~, `code` e [link](https://example.com).',
      '- a\n- b\n  - c',
      '1. um\n2. dois',
      '> citação',
      '```ts\nconst a = 1;\n```',
      '---',
      '| A | B |\n| --- | --- |\n| 1 | 2 |',
    ].join('\n\n');
    expect(toMarkdown(fromMarkdown(markdown))).toBe(`${markdown}\n`);
  });

  it.each([
    '- [ ] a\n- [x] b\n  - [ ] c\n  - d',
    '- a\n  - [x] b',
    '1. a\n   - [ ] b',
    '> - [ ] a',
    '- [ ] a **n**\n\n- b',
    '- \\[ \\] texto que só parece tarefa',
  ])('lista de tarefas vai e volta igual: %j', (markdown) => {
    expect(toMarkdown(fromMarkdown(markdown))).toBe(`${markdown}\n`);
  });

  it('conta as tarefas que citam alguém, feitas ou não', () => {
    const markdown = '@[Ana]\n\n- [ ] a @[Ana]\n  - [x] b @[Ana]\n- [ ] c @[Bia]\n- d @[Ana]\n';
    expect(countTasksWith(markdown, '@[Ana]')).toBe(2);
  });

  it.each(LOCALES)('os modelos do app cabem no editor (%s)', (locale) => {
    for (const { id } of builtinTemplates(locale)) {
      const doc = fromMarkdown(builtinTemplateMarkdown(id)!);
      const markdown = toMarkdown(doc);
      expect(fromMarkdown(markdown)).toEqual(doc);
    }
    expect(builtinTemplateMarkdown('outro.pt-BR')).toBeNull();
  });

  it('URL de issue ou PR sozinha no parágrafo vira link vivo e volta igual (ADR 0019)', () => {
    const markdown = [
      'Antes',
      'https://github.com/shyland-dev/tramaki/pull/7',
      'Veja https://github.com/shyland-dev/tramaki/issues/1 no texto.',
      '- https://github.com/shyland-dev/tramaki/issues/2',
    ].join('\n\n');
    const doc = fromMarkdown(markdown);
    expect(doc.content?.map((node) => node.type)).toEqual([
      'paragraph',
      'integrationLink',
      'paragraph',
      'bulletList',
    ]);
    expect(doc.content?.[1]?.attrs).toEqual({
      url: 'https://github.com/shyland-dev/tramaki/pull/7',
    });
    const alone = 'Antes\n\nhttps://github.com/shyland-dev/tramaki/pull/7';
    expect(toMarkdown(fromMarkdown(alone))).toBe(`${alone}\n`);
  });

  it('não liga [[Título]] dentro de bloco de código', () => {
    const doc = fromMarkdown('```\n[[Guia]]\n```', () => 'p1');
    expect(doc.content).toMatchObject([{ type: 'codeBlock', content: [{ text: '[[Guia]]' }] }]);
  });

  it('liga [[Título]] à página quando ela existe e deixa o resto como texto', () => {
    const doc = fromMarkdown('Veja [[Guia]] e [[Sumida]].', (title) =>
      title === 'Guia' ? 'p1' : null,
    );
    expect(doc.content?.[0]?.content).toEqual([
      { type: 'text', text: 'Veja ' },
      { type: 'pageLink', attrs: { pageId: 'p1', label: 'Guia' } },
      { type: 'text', text: ' e [[Sumida]].' },
    ]);
  });

  it('@[Nome] vira menção quando a pessoa existe e volta ao mesmo Markdown', () => {
    const person = (name: string) => (name === 'Ana Souza' ? 'u1' : null);
    const markdown = 'Fale com @[Ana Souza] e `@[Ana Souza]`.\n';
    const doc = fromMarkdown(markdown, undefined, person);
    expect(doc.content?.[0]?.content?.[1]).toEqual({
      type: 'mention',
      attrs: { userId: 'u1', label: 'Ana Souza' },
    });
    expect(doc.content?.[0]?.content?.filter((node) => node.type === 'mention')).toHaveLength(1);
    expect(toMarkdown(doc)).toBe(markdown);
    expect(fromMarkdown('@[Outra]', undefined, person).content?.[0]?.content).toEqual([
      { type: 'text', text: '@[Outra]' },
    ]);
  });

  it('parêntese logo depois da menção não vira link', () => {
    const mention = { type: 'mention', attrs: { userId: 'u1', label: 'Ana' } };
    const markdown = toMarkdown({
      type: 'doc',
      content: [{ type: 'paragraph', content: [mention, { type: 'text', text: '(revisora)' }] }],
    });
    const back = fromMarkdown(markdown, undefined, () => 'u1');
    expect(back.content?.[0]?.content).toEqual([mention, { type: 'text', text: '(revisora)' }]);
  });

  it('não interpreta HTML e encaixa no schema o que o editor não tem', () => {
    const doc = fromMarkdown(
      '<script>alert(1)</script>\n\n![foto](https://x.com/a.png)\n\n- [ ] tarefa',
    );
    expect(doc.content?.[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: '<script>alert(1)</script>' }],
    });
    expect(toMarkdown(doc)).toBe(
      '\\<script>alert(1)\\</script>\n\n[foto](https://x.com/a.png)\n\n- [ ] tarefa\n',
    );
  });

  it('tabela com célula vazia continua válida', () => {
    const doc = fromMarkdown('| a | b |\n| --- | --- |\n| 1 |  |');
    expect(toMarkdown(doc)).toContain('| 1 |');
  });

  it('Markdown vazio vira documento vazio', () => {
    expect(fromMarkdown('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});
