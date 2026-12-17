import { Editor } from '@tiptap/core';
import { createEditorExtensions } from '@tramaki/shared/editor';
import { highlightedCodeBlock } from './code-highlight';
import type { DrawDiagram } from './mermaid';

const SOURCE = 'graph TD; A-->B';
const draw = vi.fn<DrawDiagram>();
const diagram = (src: string) => ({ src, width: 200, height: 100, title: 'Deploy' });

function editor(editable: boolean, language = 'mermaid', diagrams = true): Editor {
  return new Editor({
    element: document.createElement('div'),
    editable,
    extensions: createEditorExtensions({
      codeBlock: highlightedCodeBlock.configure({ drawDiagram: diagrams ? draw : null }),
    }),
    content: {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text: SOURCE }] },
      ],
    },
  });
}
const block = (instance: Editor) =>
  instance.view.dom.querySelector<HTMLElement>('.tramaki-code-block')!;
const buttons = (instance: Editor) =>
  [...block(instance).querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.hidden);

describe('bloco mermaid (ADR 0043)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    draw.mockReset();
    draw.mockResolvedValue({ light: diagram('data:claro'), dark: diagram('data:escuro') });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('na leitura mostra o diagrama, e o botão volta ao código', async () => {
    const instance = editor(false);
    await vi.waitFor(() => expect(block(instance).querySelectorAll('img')).toHaveLength(2));
    expect(draw).toHaveBeenCalledWith(SOURCE);
    expect(block(instance).classList).toContain('is-diagram');
    expect(block(instance).querySelector('img')!.alt).toBe('Deploy');
    buttons(instance)[0]!.click();
    expect(block(instance).classList).not.toContain('is-diagram');
    expect(instance.getJSON().content?.[0]).toMatchObject({ type: 'codeBlock' });
    instance.destroy();
  });

  it('na edição começa pelo código e só desenha quando a pessoa pede', async () => {
    const instance = editor(true);
    expect(draw).not.toHaveBeenCalled();
    expect(block(instance).classList).not.toContain('is-diagram');
    buttons(instance)[0]!.click();
    await vi.waitFor(() => expect(block(instance).querySelectorAll('img')).toHaveLength(2));
    instance.destroy();
  });

  it('com erro no texto, mostra o código e o motivo', async () => {
    draw.mockRejectedValue(new Error('Parse error on line 1:\ndetalhe'));
    const instance = editor(false);
    const message = block(instance).querySelector<HTMLElement>('.tramaki-diagram-message')!;
    await vi.waitFor(() => expect(message.hidden).toBe(false));
    expect(message.textContent).toContain('Parse error on line 1');
    expect(message.textContent).not.toContain('detalhe');
    expect(block(instance).classList).not.toContain('is-diagram');
    instance.destroy();
  });

  it('outra linguagem e a tela de autoria não desenham', () => {
    for (const instance of [editor(false, 'json'), editor(false, 'mermaid', false)]) {
      expect(buttons(instance)).toHaveLength(0);
      instance.destroy();
    }
    expect(draw).not.toHaveBeenCalled();
  });
});
