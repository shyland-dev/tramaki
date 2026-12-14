import { Editor } from '@tiptap/core';
import { columnResizingPluginKey } from '@tiptap/pm/tables';
import { createEditorExtensions } from '@tramaki/shared/editor';
import { TableColumnResizing } from './table-resize';

function editor(withResizing: boolean): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [...createEditorExtensions(), ...(withResizing ? [TableColumnResizing] : [])],
    content: {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  attrs: { colwidth: [200] },
                  content: [{ type: 'paragraph' }],
                },
                { type: 'tableHeader', content: [{ type: 'paragraph' }] },
              ],
            },
          ],
        },
      ],
    },
  });
}

describe('tabelas (#156)', () => {
  it('quem edita ganha o arraste da largura das colunas; a leitura não', () => {
    const writer = editor(true);
    const reader = editor(false);
    expect(columnResizingPluginKey.getState(writer.state)).toBeDefined();
    expect(columnResizingPluginKey.getState(reader.state)).toBeUndefined();
    writer.destroy();
    reader.destroy();
  });

  it('a tabela ocupa a folha e aplica a largura salva da coluna', () => {
    const instance = editor(false);
    const cols = [...instance.view.dom.querySelectorAll('col')].map((col) => col.style.cssText);
    expect(instance.view.dom.querySelector('.tableWrapper > table')).not.toBeNull();
    expect(cols).toEqual(['width: 200px;', 'min-width: 48px;']);
    instance.destroy();
  });
});
