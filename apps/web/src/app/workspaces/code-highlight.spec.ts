import { Editor } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { createEditorExtensions, toMarkdown } from '@tramaki/shared/editor';
import { highlightedCodeBlock, pastedJson, PasteJsonAsCode } from './code-highlight';

function editor(content: object): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [...createEditorExtensions({ codeBlock: highlightedCodeBlock }), PasteJsonAsCode],
    content,
  });
}

/** Simula colar texto puro no editor. */
function paste(instance: Editor, text: string): boolean {
  const event = { clipboardData: { getData: () => text } } as unknown as ClipboardEvent;
  return Boolean(
    instance.view.someProp('handlePaste', (handle) => handle(instance.view, event, Slice.empty)),
  );
}

const doc = (...content: object[]) => ({ type: 'doc', content });
const code = (text: string, language: string | null = null) => ({
  type: 'codeBlock',
  attrs: { language },
  content: [{ type: 'text', text }],
});

describe('syntax highlight dos blocos de código', () => {
  it('o seletor no canto do bloco mostra e troca a linguagem (#155)', () => {
    const instance = editor(doc(code('SELECT 1;', 'sql')));
    const select = instance.view.dom.querySelector<HTMLSelectElement>(
      '.tramaki-code-language select',
    )!;
    expect(select.value).toBe('sql');
    select.value = 'python';
    select.dispatchEvent(new Event('change'));
    expect(instance.getJSON().content?.[0]?.attrs?.['language']).toBe('python');
    select.value = 'auto';
    select.dispatchEvent(new Event('change'));
    expect(instance.getJSON().content?.[0]?.attrs?.['language']).toBeNull();
    instance.destroy();
  });

  it('linguagem fora da lista entra no seletor; na leitura vira rótulo', () => {
    const instance = editor(doc(code('ls -la', 'sh')));
    const header = instance.view.dom.querySelector<HTMLElement>('.tramaki-code-language')!;
    expect(header.querySelector('select')!.value).toBe('sh');
    instance.setEditable(false);
    expect(header.querySelector('select')!.hidden).toBe(true);
    expect(header.querySelector('span')!.textContent).toBe('sh');
    expect(header.querySelector('span')!.hidden).toBe(false);
    instance.destroy();
  });

  it('marca os tokens pela linguagem do bloco e mantém o schema (cerca com a linguagem)', () => {
    const instance = editor(doc(code('{ "nome": 1 }', 'json')));
    const pre = instance.view.dom.querySelector('pre')!;
    expect(pre.querySelector('.hljs-attr')?.textContent).toBe('"nome"');
    expect(pre.querySelector('.hljs-number')?.textContent).toBe('1');
    expect(toMarkdown(instance.getJSON() as never)).toBe('```json\n{ "nome": 1 }\n```\n');
    instance.destroy();
  });

  it('sem linguagem, adivinha pelo conteúdo', () => {
    const instance = editor(doc(code('function soma(a, b) {\n  return a + b;\n}')));
    expect(instance.view.dom.querySelector('pre .hljs-keyword')?.textContent).toBe('function');
    instance.destroy();
  });

  it('reconhece JSON colado (objeto ou lista) e ignora o resto', () => {
    expect(pastedJson('  {"a": [1, 2]}\n')).toBe('{"a": [1, 2]}');
    expect(pastedJson('[1, 2]')).toBe('[1, 2]');
    expect(pastedJson('{ não é json }')).toBeNull();
    expect(pastedJson('texto qualquer')).toBeNull();
  });

  it('colar JSON num parágrafo cria um bloco json', () => {
    const instance = editor(doc({ type: 'paragraph' }));
    expect(paste(instance, '{"a": 1}')).toBe(true);
    const block = instance.getJSON().content?.find((node) => node.type === 'codeBlock');
    expect(block).toMatchObject({ attrs: { language: 'json' }, content: [{ text: '{"a": 1}' }] });
    expect(paste(instance, 'texto comum')).toBe(false);
    instance.destroy();
  });

  it('colar JSON num bloco sem linguagem marca o bloco como json; com linguagem, não mexe', () => {
    const empty = editor(doc(code('')));
    empty.commands.setTextSelection(1);
    expect(paste(empty, '{"a": 1}')).toBe(true);
    expect(empty.getJSON().content?.[0]).toMatchObject({ attrs: { language: 'json' } });
    empty.destroy();

    const typed = editor(doc(code('x', 'yaml')));
    typed.commands.setTextSelection(1);
    expect(paste(typed, '{"a": 1}')).toBe(false);
    typed.destroy();
  });
});
