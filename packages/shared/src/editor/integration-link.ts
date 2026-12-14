import { mergeAttributes, Node } from '@tiptap/core';
import { parseIntegrationUrl } from '../integration.ts';

/**
 * Link vivo para uma issue ou PR (ADR 0019): bloco atômico que guarda só a URL. No web vira um
 * cartão com título e estado, buscados na hora pela API; aqui (server, collab, Markdown) é só a
 * URL, então agentes, busca e exportação não dependem da integração.
 */
export const IntegrationLink = Node.create({
  name: 'integrationLink',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return { url: { default: '' } };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-integration-link]',
        getAttrs: (dom) => ({ url: dom.getAttribute('data-integration-link') ?? '' }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const url = String(node.attrs['url']);
    const parsed = parseIntegrationUrl(url);
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-integration-link': url,
        class: 'tramaki-integration-link',
      }),
      ['a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, parsed?.ref ?? url],
    ];
  },

  renderText({ node }) {
    return String(node.attrs['url']);
  },
});
