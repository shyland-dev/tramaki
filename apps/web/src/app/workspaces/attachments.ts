import { Extension, type AnyExtension, type Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { attachmentUrl, type AttachmentInfo } from '@tramaki/shared';
import { AttachmentFile, AttachmentImage } from '@tramaki/shared/editor';
import { currentMessages } from '../i18n/i18n';
import { storedLocale } from '../i18n/locale';

/**
 * Os nós de imagem e arquivo com os textos no idioma da tela (o shared usa pt-BR). `url` troca de onde
 * os arquivos vêm (link público, ADR 0041).
 */
export function attachmentNode(
  extension: AnyExtension,
  url: (id: string) => string = attachmentUrl,
): AnyExtension {
  if (extension.name === 'image')
    return AttachmentImage.configure({ noAlt: currentMessages().editor.attachments.noAlt, url });
  if (extension.name === 'attachment')
    return AttachmentFile.configure({ locale: storedLocale(), url });
  return extension;
}

/**
 * Colar ou arrastar arquivos para o editor (ADR 0033), e o clique em imagem e anexo: na edição ele
 * seleciona, e abrir fica com Ctrl/Cmd+clique (ou Enter no link). Para quem só lê, o link abre.
 */
export function attachmentInput(send: (files: File[]) => void) {
  return Extension.create({
    name: 'attachmentInput',
    addProseMirrorPlugins: () => [
      new Plugin({
        key: new PluginKey('attachmentInput'),
        props: {
          handlePaste: (_view, event) => {
            const files = pastedFiles(event.clipboardData);
            if (files.length) send(files);
            return files.length > 0;
          },
          handleDrop: (view, event) => {
            const files = [...(event.dataTransfer?.files ?? [])];
            // `dragging`: é um bloco da própria página mudando de lugar (o navegador também manda a imagem).
            if (view.dragging || !files.length) return false;
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (at) {
              const selection = TextSelection.near(view.state.doc.resolve(at.pos));
              view.dispatch(view.state.tr.setSelection(selection));
            }
            send(files);
            return true;
          },
          handleDOMEvents: {
            click: (view, event) => {
              const target = event.target as Element;
              if (view.editable && target.closest('.tramaki-image a, .tramaki-file a')) {
                // `detail` 0: veio do teclado (Enter no link).
                if (event.detail > 0 && !event.ctrlKey && !event.metaKey) event.preventDefault();
              }
              return false;
            },
          },
        },
      }),
    ],
  });
}

/** Arquivos colados. Com texto junto (Word, planilha), o que vale é o texto, não a foto dele. */
export function pastedFiles(data: Pick<DataTransfer, 'files' | 'getData'> | null): File[] {
  if (!data || data.getData('text/plain').trim()) return [];
  return [...data.files];
}

/** Largura e altura da imagem, para a página reservar o lugar antes de ela carregar. */
export async function imageSize(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

export interface SentFile {
  info: AttachmentInfo;
  size: { width: number; height: number } | null;
}

/**
 * Põe os arquivos enviados depois do bloco do cursor, ou no lugar dele quando é uma linha vazia. O
 * cursor não sai do lugar: a pessoa pode ter continuado a escrever durante o envio.
 */
export function insertAttachments(editor: Editor, files: SentFile[]): void {
  if (editor.isDestroyed || !files.length) return;
  const { state } = editor;
  const { schema, selection, doc } = state;
  const nodes = files.map(({ info, size }) =>
    info.image
      ? schema.nodes['image']!.create({ attachmentId: info.id, ...size })
      : schema.nodes['attachment']!.create({
          attachmentId: info.id,
          name: info.name,
          size: info.size,
        }),
  );
  const { $to } = selection;
  const type = nodes[0]!.type;

  let from = doc.content.size;
  let to = from;
  let last = true;
  for (let depth = $to.depth; depth >= 0; depth--) {
    const index = $to.indexAfter(depth);
    const container = $to.node(depth);
    if (!container.canReplaceWith(index, index, type)) continue;
    from = to = depth === $to.depth ? $to.pos : $to.after(depth + 1);
    last = index === container.childCount;
    const line = $to.parent;
    const emptyLine =
      selection.empty &&
      depth === $to.depth - 1 &&
      line.type.name === 'paragraph' &&
      !line.childCount;
    // Num item de lista a primeira linha tem que ficar, mesmo vazia.
    if (emptyLine && container.canReplaceWith(index - 1, index, type)) from = $to.before($to.depth);
    break;
  }
  const paragraph = schema.nodes['paragraph']!;
  // Sempre sobra uma linha depois para continuar escrevendo.
  const content = Fragment.from(last ? [...nodes, paragraph.create()] : nodes);
  const tr = state.tr.replaceWith(from, to, content);
  if (from !== to)
    tr.setSelection(TextSelection.near(tr.doc.resolve(from + content.size - (last ? 1 : 0))));
  editor.view.dispatch(tr.scrollIntoView());
}
