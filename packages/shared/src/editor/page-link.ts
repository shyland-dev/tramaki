import { mergeAttributes, Node, type JSONContent } from '@tiptap/core';
import { PAGE_LINK_TEXT, replaceInText, unescapeLabel } from './text-nodes.ts';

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

/**
 * Página citada por um `[[Título]]` que ficou como texto (a página ainda não existia ao salvar), ou
 * null. Não diferencia maiúsculas. Com título repetido, vale a do mesmo space (`spaceId`); se ainda
 * houver mais de uma, é ambíguo e continua texto. `pages` deve ter só o que a pessoa pode ver.
 */
export function pageTitleResolver(
  pages: readonly { id: string; title: string; spaceId: string }[],
): (title: string, spaceId?: string) => string | null {
  const byTitle = new Map<string, { id: string; spaceId: string }[]>();
  for (const page of pages) {
    const key = page.title.toLowerCase();
    const same = byTitle.get(key);
    if (same) same.push(page);
    else byTitle.set(key, [page]);
  }
  return (title, spaceId) => {
    const found = byTitle.get(title.toLowerCase()) ?? [];
    const near = found.filter((page) => page.spaceId === spaceId);
    const candidates = near.length ? near : found;
    return candidates.length === 1 ? candidates[0]!.id : null;
  };
}

/** Cópia do documento com os `[[Título]]` em texto que `resolve` reconhece trocados por links. */
export function withTitleLinks(
  doc: JSONContent,
  resolve: (title: string) => string | null,
): JSONContent {
  const visit = (node: JSONContent): JSONContent => {
    if (node.type === 'codeBlock' || !node.content) return node;
    return {
      ...node,
      content: node.content.flatMap((child) =>
        child.type === 'text'
          ? replaceInText(child, PAGE_LINK_TEXT, (label) => {
              const pageId = resolve(label);
              return pageId ? { type: 'pageLink', attrs: { pageId, label } } : null;
            })
          : [visit(child)],
      ),
    };
  };
  return visit(doc);
}

/** Trechos `[[Título]]` de um texto, com a posição de cada um. */
export function findTitleLinks(text: string): { title: string; from: number; to: number }[] {
  return [...text.matchAll(PAGE_LINK_TEXT)].map((match) => ({
    title: unescapeLabel(match[1]!),
    from: match.index,
    to: match.index + match[0].length,
  }));
}
