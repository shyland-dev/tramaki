import type { PageNode } from '@tramaki/shared';
import { findTitleLinks, PageLink } from '@tramaki/shared/editor';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Suggestion, type SuggestionOptions } from '@tiptap/suggestion';
import { currentMessages } from '../i18n/i18n';

/** O que o editor precisa saber da aplicação para mostrar e criar links entre páginas. */
export interface PageLinkHooks {
  /** Página pelo id; `undefined` = excluída ou de fora (link quebrado). */
  page: (id: string) => PageNode | undefined;
  href: (id: string) => string;
  open: (id: string) => void;
  /** Página de um `[[Título]]` que ficou como texto (criada depois de salvar), ou null. */
  byTitle?: (title: string) => string | null;
  /** Sugestões ao digitar `[[` (itens, comando e render vêm do componente). Sem isso, só leitura. */
  suggestion?: Omit<SuggestionOptions<PageNode, PageNode>, 'editor'>;
}

/**
 * O nó `pageLink` do shared com o comportamento do navegador: mostra o título atual da página,
 * marca link quebrado e abre a página no clique. O schema é o mesmo (só muda a view).
 */
export function pageLinkExtension(hooks: PageLinkHooks) {
  return PageLink.extend({
    addNodeView() {
      return ({ node: initial }) => {
        const dom = document.createElement('a');
        let pageId = '';
        const render = (attrs: Record<string, unknown>) => {
          pageId = String(attrs['pageId'] ?? '');
          const target = hooks.page(pageId);
          dom.className = target ? 'tramaki-page-link' : 'tramaki-page-link is-broken';
          const t = currentMessages().pageExtras;
          dom.textContent = target?.title ?? (String(attrs['label'] || '') || t.pageFallback);
          if (target) {
            dom.href = hooks.href(pageId);
            dom.title = t.openPage(target.title);
            dom.removeAttribute('aria-disabled');
          } else {
            dom.removeAttribute('href');
            dom.title = t.brokenLink;
            dom.setAttribute('aria-disabled', 'true');
          }
        };
        render(initial.attrs);
        dom.addEventListener('click', (event) => {
          event.preventDefault();
          if (hooks.page(pageId)) hooks.open(pageId);
        });
        return {
          dom,
          update: (node) => {
            if (node.type.name !== 'pageLink') return false;
            render(node.attrs);
            return true;
          },
        };
      };
    },

    addProseMirrorPlugins() {
      const titleLinks = hooks.byTitle ? [titleLinksPlugin(hooks, hooks.byTitle)] : [];
      if (!hooks.suggestion) return titleLinks;
      return [
        ...titleLinks,
        Suggestion<PageNode, PageNode>({
          editor: this.editor,
          pluginKey: new PluginKey('pageLinkSuggestion'),
          char: '[[',
          allowSpaces: true,
          // `[[` vale no meio da frase também, como no Obsidian.
          allowedPrefixes: null,
          ...hooks.suggestion,
        }),
      ];
    },
  });
}

/**
 * `[[Título]]` em texto cuja página já existe: aparece e abre como link, sem mudar o documento (abrir
 * a página não pode virar uma edição na sessão ao vivo).
 */
function titleLinksPlugin(hooks: PageLinkHooks, byTitle: (title: string) => string | null): Plugin {
  const decorate = (doc: ProseMirrorNode) => {
    const decorations: Decoration[] = [];
    doc.descendants((node, pos, parent) => {
      if (node.type.spec.code) return false;
      if (!node.isText || parent?.type.spec.code) return true;
      if (node.marks.some((mark) => mark.type.name === 'code')) return true;
      for (const { title, from, to } of findTitleLinks(node.text ?? '')) {
        const pageId = byTitle(title);
        const target = pageId ? hooks.page(pageId) : undefined;
        if (!target) continue;
        decorations.push(
          Decoration.inline(pos + from, pos + to, {
            nodeName: 'a',
            class: 'tramaki-page-link',
            href: hooks.href(target.id),
            title: currentMessages().pageExtras.openPage(target.title),
            'data-title-link': target.id,
          }),
        );
      }
      return true;
    });
    return DecorationSet.create(doc, decorations);
  };
  const key = new PluginKey<DecorationSet>('titleLinks');
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, state) => decorate(state.doc),
      apply: (tr, current) => (tr.docChanged ? decorate(tr.doc) : current),
    },
    props: {
      decorations: (state) => key.getState(state),
      handleDOMEvents: {
        // Sem isto o cursor entra no `[[`, a lista de sugestões abre e o trecho é redesenhado antes do clique.
        mousedown: (_, event) => {
          if (event.button !== 0) return false;
          if (!(event.target as Element).closest?.('[data-title-link]')) return false;
          event.preventDefault();
          return true;
        },
        click: (_, event) => {
          const link = (event.target as Element).closest?.('[data-title-link]');
          if (!link) return false;
          event.preventDefault();
          hooks.open(link.getAttribute('data-title-link')!);
          return true;
        },
      },
    },
  });
}

/** Busca sem diferenciar maiúsculas nem acentos ("instalacao" acha "Instalação"). */
export function matchPages(pages: PageNode[], query: string, limit = 8): PageNode[] {
  const needle = fold(query.trim());
  return pages.filter((page) => fold(page.title).includes(needle)).slice(0, limit);
}

/** Sem maiúsculas nem acentos, para comparar textos digitados. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
