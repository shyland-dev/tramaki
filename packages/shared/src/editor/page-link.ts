import { mergeAttributes, Node, type JSONContent } from '@tiptap/core';

/**
 * Link para outra página do workspace (issue #39). Nó inline atômico: guarda o id da página, então
 * sobrevive a renomear e mover. `label` é o título no momento em que a revisão foi salva (o server
 * atualiza ao salvar) e vira `[[Título]]` no Markdown, que agentes de IA entendem como no Obsidian.
 */
export const PageLink = Node.create({
  name: 'pageLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      pageId: { default: null },
      label: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'a[data-page-link]',
        getAttrs: (dom) => ({
          pageId: dom.getAttribute('data-page-link'),
          label: dom.textContent ?? '',
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'a',
      mergeAttributes(HTMLAttributes, {
        'data-page-link': node.attrs['pageId'],
        class: 'tramaki-page-link',
      }),
      String(node.attrs['label'] || 'Página'),
    ];
  },

  renderText({ node }) {
    return `[[${String(node.attrs['label'])}]]`;
  },
});

/** Ids das páginas citadas no documento, sem repetição, na ordem em que aparecem. */
export function collectPageLinks(doc: JSONContent): string[] {
  const ids = new Set<string>();
  const visit = (node: JSONContent) => {
    const pageId = node.attrs?.['pageId'];
    if (node.type === 'pageLink' && typeof pageId === 'string' && pageId) ids.add(pageId);
    node.content?.forEach(visit);
  };
  visit(doc);
  return [...ids];
}

/**
 * Cópia do documento com o `label` de cada link trocado pelo título atual da página.
 * Links para páginas que não estão em `titles` (excluídas ou de fora) ficam como estão.
 */
export function withPageLinkLabels(doc: JSONContent, titles: Map<string, string>): JSONContent {
  const visit = (node: JSONContent): JSONContent => {
    const pageId = node.attrs?.['pageId'];
    if (node.type === 'pageLink' && typeof pageId === 'string' && titles.has(pageId))
      return { ...node, attrs: { ...node.attrs, label: titles.get(pageId) } };
    return node.content ? { ...node, content: node.content.map(visit) } : node;
  };
  return visit(doc);
}
