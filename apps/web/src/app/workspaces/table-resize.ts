import { Extension } from '@tiptap/core';
import { columnResizing } from '@tiptap/pm/tables';

/** Largura mínima de uma coluna ao arrastar (px, a unidade do atributo `colwidth` do schema). */
export const TABLE_CELL_MIN_WIDTH = 48;

/**
 * Arrastar a borda de uma coluna muda a largura dela (#156). Só no editor de quem edita ao vivo: a
 * leitura mostra as larguras salvas, mas não deixa arrastar. A largura fica no atributo `colwidth`
 * das células (já existe no schema do TableKit); o Markdown continua sem larguras, como toda tabela
 * GFM. O plugin entra aqui, e não via `resizable` do TableKit, porque o TableKit só o liga se
 * `editor.isEditable` já for verdadeiro na criação, e nesse momento a view ainda não existe.
 */
export const TableColumnResizing = Extension.create({
  name: 'tableColumnResizing',
  addProseMirrorPlugins() {
    return [
      columnResizing({
        cellMinWidth: TABLE_CELL_MIN_WIDTH,
        defaultCellMinWidth: TABLE_CELL_MIN_WIDTH,
        View: null,
        lastColumnResizable: false,
      }),
    ];
  },
});
