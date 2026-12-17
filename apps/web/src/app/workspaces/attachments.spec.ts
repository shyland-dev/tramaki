import { Editor, type JSONContent } from '@tiptap/core';
import { createEditorExtensions } from '@tramaki/shared/editor';
import { attachmentNode, insertAttachments, pastedFiles, type SentFile } from './attachments';

const id = '11111111-2222-4333-8444-555555555555';
const image: SentFile = {
  info: { id, name: 'a.png', size: 10, image: true },
  size: { width: 4, height: 2 },
};
const file: SentFile = { info: { id, name: 'a.pdf', size: 2048, image: false }, size: null };
const p = (text?: string): JSONContent => ({
  type: 'paragraph',
  ...(text && { content: [{ type: 'text', text }] }),
});

describe('imagens e anexos no editor', () => {
  let editor: Editor;
  const open = (...content: JSONContent[]) => {
    editor = new Editor({
      extensions: createEditorExtensions().map((extension) => attachmentNode(extension)),
      content: { type: 'doc', content },
    });
  };
  const blocks = (node: JSONContent = editor.getJSON()) => node.content!.map((child) => child.type);
  afterEach(() => editor?.destroy());

  it('entra depois do bloco do cursor, sem mudar o cursor de lugar', () => {
    open(p('um'), p('dois'));
    editor.commands.setTextSelection(2);
    insertAttachments(editor, [image, file]);
    expect(blocks()).toEqual(['paragraph', 'image', 'attachment', 'paragraph']);
    expect(editor.state.selection.from).toBe(2);
    expect(editor.getHTML()).toContain('width="4"');
    expect(editor.getHTML()).toContain('2 KB');
  });

  it('toma o lugar da linha vazia e deixa uma linha para continuar', () => {
    open(p());
    insertAttachments(editor, [image]);
    expect(blocks()).toEqual(['image', 'paragraph']);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('com uma imagem selecionada, entra depois dela em vez de trocar', () => {
    open(p('um'), { type: 'image', attrs: { attachmentId: id } }, p('dois'));
    editor.commands.setNodeSelection(4);
    insertAttachments(editor, [file]);
    expect(blocks()).toEqual(['paragraph', 'image', 'attachment', 'paragraph']);
  });

  it('item de lista vazio mantém a primeira linha; código recebe a imagem depois dele', () => {
    open({ type: 'bulletList', content: [{ type: 'listItem', content: [p()] }] });
    editor.commands.setTextSelection(3);
    insertAttachments(editor, [image]);
    expect(blocks(editor.getJSON().content![0]!.content![0])).toEqual([
      'paragraph',
      'image',
      'paragraph',
    ]);
    editor.destroy();
    open({ type: 'codeBlock', content: [{ type: 'text', text: 'x' }] });
    editor.commands.setTextSelection(1);
    insertAttachments(editor, [image]);
    expect(blocks()).toEqual(['codeBlock', 'image', 'paragraph']);
  });

  it('imagem sem descrição dá nome ao link dela', () => {
    open({ type: 'image', attrs: { attachmentId: id } });
    expect(editor.getHTML()).toContain('aria-label="Imagem sem descrição"');
  });

  it('colar do Word ou da planilha continua a ser texto', () => {
    const files = [new File(['x'], 'a.png')] as unknown as FileList;
    expect(pastedFiles({ files, getData: () => 'texto' })).toEqual([]);
    expect(pastedFiles({ files, getData: () => '' })).toHaveLength(1);
  });
});
