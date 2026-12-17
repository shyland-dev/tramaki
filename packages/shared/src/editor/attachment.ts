import { mergeAttributes, Node, type JSONContent } from '@tiptap/core';
import { attachmentIdOf, attachmentUrl, formatBytes } from '../attachment.ts';

/**
 * Imagem enviada para o Tramaki (ADR 0033). Guarda o id do anexo, nunca uma URL de fora: abrir uma
 * página não faz o navegador de quem lê chamar outro site. `alt` é a descrição para quem não vê.
 */
export const AttachmentImage = Node.create<{ noAlt: string; url: (id: string) => string }>({
  name: 'image',
  addOptions: () => ({ noAlt: 'Imagem sem descrição', url: attachmentUrl }),
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      attachmentId: { default: null },
      alt: { default: '' },
      /** Tamanho original, para a página não pular enquanto a imagem carrega. */
      width: { default: null },
      height: { default: null },
    };
  },

  parseHTML() {
    const read = (dom: HTMLElement) => {
      const image = dom.matches('img') ? dom : dom.querySelector('img');
      const attachmentId = attachmentIdOf(image?.getAttribute('src') ?? '');
      if (!image || !attachmentId) return false;
      const size = (name: string) => Number(image.getAttribute(name)) || null;
      return {
        attachmentId,
        alt: image.getAttribute('alt') ?? '',
        width: size('width'),
        height: size('height'),
      };
    };
    return [
      { tag: 'figure[data-attachment-image]', getAttrs: read },
      { tag: 'img[src]', getAttrs: read },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const src = this.options.url(String(node.attrs['attachmentId']));
    const { width, height } = node.attrs as Record<string, unknown>;
    const alt = String(node.attrs['alt'] ?? '');
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-attachment-image': '', class: 'tramaki-image' }),
      [
        'a',
        {
          href: src,
          target: '_blank',
          rel: 'noopener',
          // Sem descrição, o link ficaria sem nome para o leitor de tela.
          ...(!alt && { 'aria-label': this.options.noAlt }),
        },
        [
          'img',
          {
            src,
            alt,
            loading: 'lazy',
            ...(width && height ? { width: String(width), height: String(height) } : {}),
          },
        ],
      ],
    ];
  },

  renderText({ node }) {
    return String(node.attrs['alt']);
  },
});

/** Arquivo para baixar (ADR 0033). */
export const AttachmentFile = Node.create<{ locale: string; url: (id: string) => string }>({
  name: 'attachment',
  addOptions: () => ({ locale: 'pt-BR', url: attachmentUrl }),
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return { attachmentId: { default: null }, name: { default: '' }, size: { default: null } };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-attachment-file]',
        getAttrs: (dom) => {
          const link = dom.querySelector('a');
          const attachmentId = attachmentIdOf(link?.getAttribute('href') ?? '');
          return attachmentId
            ? {
                attachmentId,
                name: dom.getAttribute('data-attachment-file') ?? '',
                size: Number(dom.getAttribute('data-size')) || null,
              }
            : false;
        },
      },
    ];
  },

  renderHTML({ node }) {
    const name = String(node.attrs['name'] || 'arquivo');
    const size = Number(node.attrs['size']) || 0;
    return [
      'div',
      {
        'data-attachment-file': name,
        ...(size && { 'data-size': String(size) }),
        class: 'tramaki-file',
      },
      [
        'a',
        {
          href: this.options.url(String(node.attrs['attachmentId'])),
          target: '_blank',
          rel: 'noopener',
        },
        name,
      ],
      ...(size ? [['span', {}, formatBytes(size, this.options.locale)] as const] : []),
    ];
  },

  renderText({ node }) {
    return String(node.attrs['name']);
  },
});

/** Anexos do documento (id → nome guardado no nó, vazio nas imagens), na ordem em que aparecem. */
export function collectAttachments(doc: JSONContent): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (node: JSONContent) => {
    const id = node.attrs?.['attachmentId'];
    if ((node.type === 'image' || node.type === 'attachment') && typeof id === 'string' && id)
      if (!found.has(id)) found.set(id, String(node.attrs?.['name'] ?? ''));
    node.content?.forEach(visit);
  };
  visit(doc);
  return found;
}

/** Cópia do documento sem imagens e anexos. O bloco que ficaria vazio ganha um parágrafo. */
export function withoutAttachments(doc: JSONContent): JSONContent {
  if (!doc.content) return doc;
  const content = doc.content
    .filter((node) => node.type !== 'image' && node.type !== 'attachment')
    .map(withoutAttachments);
  if (doc.content.length && !content.length) content.push({ type: 'paragraph' });
  return { ...doc, content };
}
