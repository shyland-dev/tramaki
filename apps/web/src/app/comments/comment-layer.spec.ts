import { Editor } from '@tiptap/core';
import { anchorOf, type CommentThread } from '@tramaki/shared';
import { createEditorExtensions, TextPositions } from '@tramaki/shared/editor';
import { CommentLayer, locateThreads } from './comment-layer';

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('realce dos comentários (ADR 0036)', () => {
  let editor: Editor;
  const layer = new CommentLayer();
  const thread = (id: string, quote: string, resolved = false): CommentThread => {
    const { text } = new TextPositions(editor.state.doc);
    const start = text.indexOf(quote);
    return {
      id,
      anchor: anchorOf(text, start, start + quote.length),
      resolved: resolved ? { by: 'Ana', at: '' } : null,
      comments: [{ id: 'c', author: { id: 'a', name: 'Ana' }, body: 'oi', createdAt: '' }],
    };
  };

  beforeEach(() => {
    editor = new Editor({
      extensions: [...createEditorExtensions(), layer.extension],
      content: {
        type: 'doc',
        content: [paragraph('Rode os testes antes'), paragraph('Depois avise o time no canal')],
      },
    });
  });
  afterEach(() => editor.destroy());

  it('marca os abertos na ordem do texto, sem mudar o documento', () => {
    const before = editor.getJSON();
    const threads = [
      thread('b', 'avise o time'),
      thread('a', 'os testes'),
      thread('c', 'canal', true),
      { ...thread('d', 'Rode'), anchor: null },
    ];
    const marks = locateThreads(editor.state.doc, threads);
    expect(marks.map(({ id }) => id)).toEqual(['a', 'b']);
    layer.show(editor.view, marks, 'b');
    const texts = [...editor.view.dom.querySelectorAll('.tramaki-comment')].map(
      (item) => item.textContent,
    );
    expect(texts).toEqual(['os testes', 'avise o time']);
    expect(editor.view.dom.querySelector('.tramaki-comment--current')?.textContent).toBe(
      'avise o time',
    );
    expect(editor.getJSON()).toEqual(before);
  });

  it('a marca acompanha o texto digitado antes dela, e o balão abre a conversa', () => {
    let picked = '';
    layer.pick = (id) => (picked = id);
    layer.show(editor.view, locateThreads(editor.state.doc, [thread('a', 'os testes')]), null);
    editor.commands.insertContentAt(1, 'Sempre: ');
    expect(editor.view.dom.querySelector('.tramaki-comment')?.textContent).toBe('os testes');
    editor.view.dom.querySelector<HTMLButtonElement>('.tramaki-comment-pin')!.click();
    expect(picked).toBe('a');
  });
});
