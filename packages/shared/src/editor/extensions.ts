import type { AnyExtension } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { PageLink } from './page-link.ts';

/**
 * Extensões que definem o schema do documento (ADR 0006). Mesma lista no web (editor), no server
 * (validação e Markdown) e no collab. Só extensões MIT. Extensão nova entra aqui e no `toMarkdown`.
 * Sublinhado fica de fora: não existe em Markdown e a Produção é guardada também como Markdown.
 */
export function createEditorExtensions(options: { undoRedo?: boolean } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      underline: false,
      // Na sessão colaborativa o desfazer vem do Yjs (só desfaz o que a própria pessoa fez).
      undoRedo: options.undoRedo === false ? false : undefined,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    // Tabelas sem redimensionar colunas: larguras fixas não fazem sentido no Markdown nem no celular.
    TableKit.configure({ table: { resizable: false } }),
    PageLink,
  ];
}

export const editorExtensions: AnyExtension[] = createEditorExtensions();
