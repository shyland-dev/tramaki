import type { PageNode } from '@tramaki/shared';
import { PageLink } from '@tramaki/shared/editor';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionOptions } from '@tiptap/suggestion';
import { currentMessages } from '../i18n/i18n';

/** O que o editor precisa saber da aplicação para mostrar e criar links entre páginas. */
export interface PageLinkHooks {
  /** Página pelo id; `undefined` = excluída ou de fora (link quebrado). */
  page: (id: string) => PageNode | undefined;
  href: (id: string) => string;
  open: (id: string) => void;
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
      if (!hooks.suggestion) return [];
      return [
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
