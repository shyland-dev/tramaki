import { Editor } from '@tiptap/core';
import { editorExtensions } from '@tramaki/shared/editor';
import { TapBelowToAddLine } from './tap-below';

function editor(content: object, editable = true): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  return new Editor({
    element,
    extensions: [...editorExtensions, TapBelowToAddLine],
    content,
    editable,
  });
}

/** Clique no fundo do editor, abaixo do último bloco (no jsdom os blocos medem 0). */
function tapBelow(instance: Editor, target: Element = instance.view.dom): void {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 500 }));
}

const paragraph = (text?: string) => ({
  type: 'paragraph',
  ...(text && { content: [{ type: 'text', text }] }),
});

describe('tocar abaixo da última linha', () => {
  it('cria um parágrafo no fim e põe o cursor nele', () => {
    const instance = editor({
      type: 'doc',
      content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] }],
    });
    tapBelow(instance);
    const content = instance.getJSON().content!;
    expect(content.map((node) => node.type)).toEqual(['codeBlock', 'paragraph']);
    expect(instance.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(instance.state.selection.from).toBe(instance.state.doc.content.size - 1);
    instance.destroy();
  });

  it('se o último bloco já é um parágrafo vazio, só leva o cursor para ele', () => {
    const instance = editor({ type: 'doc', content: [paragraph('Oi'), paragraph()] });
    tapBelow(instance);
    expect(instance.getJSON().content).toHaveLength(2);
    expect(instance.state.selection.$from.parent.content.size).toBe(0);
    instance.destroy();
  });

  it('clique dentro de um bloco ou com o editor só leitura não cria nada', () => {
    const instance = editor({ type: 'doc', content: [paragraph('Oi')] });
    tapBelow(instance, instance.view.dom.firstElementChild!);
    expect(instance.getJSON().content).toHaveLength(1);
    instance.destroy();

    const readOnly = editor({ type: 'doc', content: [paragraph('Oi')] }, false);
    tapBelow(readOnly);
    expect(readOnly.getJSON().content).toHaveLength(1);
    readOnly.destroy();
  });
});
