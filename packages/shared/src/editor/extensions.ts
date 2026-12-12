import type { AnyExtension } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { PageLink } from './page-link.ts';

/**
 * Extensões que definem o schema do documento (ADR 0006). Mesma lista no web (editor), no server
 * (validação e Markdown) e no collab. Só extensões MIT. Extensão nova entra aqui e no `toMarkdown`.
 * Sublinhado fica de fora: não existe em Markdown e a Produção é guardada também como Markdown.
 */
export const editorExtensions: AnyExtension[] = [
  StarterKit.configure({
    underline: false,
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
  }),
  // Tabelas sem redimensionar colunas: larguras fixas não fazem sentido no Markdown nem no celular.
  TableKit.configure({ table: { resizable: false } }),
  PageLink,
];
