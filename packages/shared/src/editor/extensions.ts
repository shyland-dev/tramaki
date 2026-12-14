import type { AnyExtension } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { PageLink } from './page-link.ts';

/**
 * Extensões que definem o schema do documento (ADR 0006). Mesma lista no web (editor), no server
 * (validação e Markdown) e no collab. Só extensões MIT. Extensão nova entra aqui e no `toMarkdown`.
 * Sublinhado fica de fora: não existe em Markdown e a Produção é guardada também como Markdown.
 */
export function createEditorExtensions(
  options: {
    undoRedo?: boolean;
    /**
     * Troca o bloco de código do StarterKit (ex.: o do web, com syntax highlight). Precisa ser o mesmo
     * nó `codeBlock` com o atributo `language`: o schema não muda, só a exibição.
     */
    codeBlock?: AnyExtension;
  } = {},
): AnyExtension[] {
  return [
    StarterKit.configure({
      underline: false,
      // Na sessão colaborativa o desfazer vem do Yjs (só desfaz o que a própria pessoa fez).
      undoRedo: options.undoRedo === false ? false : undefined,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      ...(options.codeBlock && { codeBlock: false }),
    }),
    ...(options.codeBlock ? [options.codeBlock] : []),
    // Tabelas sem redimensionar colunas: larguras fixas não fazem sentido no Markdown nem no celular.
    TableKit.configure({ table: { resizable: false } }),
    PageLink,
  ];
}

export const editorExtensions: AnyExtension[] = createEditorExtensions();
