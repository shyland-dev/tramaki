import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

/**
 * Tocar/clicar no espaço vazio abaixo do conteúdo (issue #111): se o último bloco não for um
 * parágrafo vazio, cria um no fim; em qualquer caso o cursor vai para lá. Evita ter que ir até a
 * última linha e apertar Enter (sobretudo depois de uma tabela, lista ou bloco de código).
 */
export const TapBelowToAddLine = Extension.create({
  name: 'tapBelowToAddLine',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('tapBelowToAddLine'),
        props: {
          handleDOMEvents: {
            click: (view, event) => {
              // Só o fundo do editor conta: clique num bloco segue o comportamento normal.
              if (!view.editable || event.target !== view.dom) return false;
              const last = view.dom.lastElementChild;
              if (last && event.clientY <= last.getBoundingClientRect().bottom) return false;
              const { doc, schema } = view.state;
              const end = doc.lastChild;
              const emptyParagraph = end?.type.name === 'paragraph' && end.content.size === 0;
              let tr = view.state.tr;
              if (!emptyParagraph)
                tr = tr.insert(doc.content.size, schema.nodes['paragraph']!.create());
              tr = tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView();
              view.dispatch(tr);
              view.focus();
              return true;
            },
          },
        },
      }),
    ];
  },
});
