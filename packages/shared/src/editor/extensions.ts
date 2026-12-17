import type { AnyExtension } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { AttachmentFile, AttachmentImage } from './attachment.ts';
import { IntegrationLink } from './integration-link.ts';
import { Mention } from './mention.ts';
import { PageLink } from './page-link.ts';
import { Tasks } from './task-list.ts';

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
    /*
     * Tabelas: o arraste da largura das colunas só entra no editor do web, para quem edita (#156,
     * apps/web table-resize.ts). As larguras ficam no `colwidth` das células e não vão para o Markdown.
     * cellMinWidth (px) é a largura mínima de uma coluna sem largura própria.
     */
    TableKit.configure({ table: { resizable: false, cellMinWidth: 48 } }),
    ...Tasks,
    PageLink,
    Mention,
    IntegrationLink,
    AttachmentImage,
    AttachmentFile,
  ];
}

export const editorExtensions: AnyExtension[] = createEditorExtensions();
