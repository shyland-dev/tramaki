import {
  parseIntegrationUrl,
  type IntegrationPreview,
  type IntegrationProvider,
} from '@tramaki/shared';
import { Extension } from '@tiptap/core';
import { IntegrationLink } from '@tramaki/shared/editor';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { iconGit, iconGithub, iconKanban } from '@shyland-dev/ui/icons';

/** O que o cartão precisa da aplicação: os detalhes da issue/PR (null = sem resposta do server). */
export interface IntegrationLinkHooks {
  preview: (url: string) => Promise<IntegrationPreview | null>;
}

const STATE_LABELS: Record<string, string> = {
  open: 'Aberta',
  progress: 'Em andamento',
  closed: 'Fechada',
  merged: 'Mesclado',
  draft: 'Rascunho',
};

/** SVGs estáticos da lib de ícones (não vêm de quem escreve a página). */
const ICONS: Record<IntegrationProvider, string> = {
  github: iconGithub.svg,
  jira: iconKanban.svg,
  bitbucket: iconGit.svg,
};

/** Hooks a partir da API: sem workspace aberto (ou erro), o cartão fica só com o link. */
export function integrationPreviewHooks(
  wiki: {
    integrationPreview: (
      workspaceId: string,
      url: string,
    ) => Promise<{ data?: IntegrationPreview }>;
  },
  workspaceId: () => string | null | undefined,
): IntegrationLinkHooks {
  return {
    preview: async (url) => {
      const id = workspaceId();
      return id ? ((await wiki.integrationPreview(id, url)).data ?? null) : null;
    },
  };
}

/**
 * O nó `integrationLink` do shared com o cartão do navegador: ícone, referência (`dono/repo#n` ou
 * a chave do Jira), título, estado e pessoa (autor ou responsável). Sem conexão (ou offline), o
 * cartão mostra só o link.
 */
export function integrationLinkExtension(hooks: IntegrationLinkHooks) {
  return IntegrationLink.extend({
    addNodeView() {
      return ({ node: initial }) => {
        const dom = document.createElement('div');
        dom.className = 'tramaki-integration-link';
        dom.setAttribute('data-integration-link', '');
        const card = document.createElement('a');
        card.className = 'tramaki-integration-card';
        card.target = '_blank';
        card.rel = 'noopener noreferrer';
        dom.append(card);
        let url = '';

        const render = (preview: IntegrationPreview | null) => {
          const ref = preview ?? parseIntegrationUrl(url);
          card.href = ref?.url ?? url;
          card.replaceChildren();
          const icon = document.createElement('span');
          icon.className = 'tramaki-integration-card__icon';
          icon.setAttribute('aria-hidden', 'true');
          icon.innerHTML = ICONS[ref?.provider ?? 'github'];
          const text = document.createElement('span');
          text.className = 'tramaki-integration-card__text';
          const title = document.createElement('span');
          title.className = 'tramaki-integration-card__title';
          const meta = document.createElement('span');
          meta.className = 'tramaki-integration-card__meta';
          meta.textContent = ref?.ref ?? url;
          if (preview?.available) {
            title.textContent = preview.title;
            const person =
              preview.provider === 'jira'
                ? (preview.person ?? 'sem responsável')
                : (preview.person ?? 'autor desconhecido');
            meta.textContent = `${preview.ref} · ${person}`;
            const state = document.createElement('span');
            state.className = `tramaki-integration-card__state is-${preview.state}`;
            state.textContent = preview.stateLabel ?? STATE_LABELS[preview.state] ?? preview.state;
            text.append(title, meta);
            card.append(icon, text, state);
          } else {
            title.textContent = url;
            text.append(title, meta);
            card.append(icon, text);
          }
        };

        let request = 0;
        const load = (next: string) => {
          if (next === url) return;
          url = next;
          render(null);
          const mine = ++request;
          hooks
            .preview(url)
            .then((preview) => {
              if (mine === request && preview) render(preview);
            })
            .catch(() => undefined);
        };
        load(String(initial.attrs['url'] ?? ''));

        return {
          dom,
          update: (node) => {
            if (node.type.name !== 'integrationLink') return false;
            load(String(node.attrs['url'] ?? ''));
            return true;
          },
          // O cartão é um nó atômico: o clique abre o link, sem o editor tentar editar o texto dele.
          stopEvent: (event) => event.type === 'click',
          ignoreMutation: () => true,
        };
      };
    },

    addExtensions() {
      // Extensão à parte com prioridade acima do Link: o colar da URL sozinha vira cartão, não link
      // de texto. A prioridade não fica no nó porque o primeiro bloco do schema vira o bloco padrão.
      return [
        Extension.create({
          name: 'integrationLinkPaste',
          priority: 1100,
          addProseMirrorPlugins: () => [
            new Plugin({
              key: new PluginKey('integrationLinkPaste'),
              props: {
                // URL de issue/PR colada sozinha numa linha vazia vira cartão (antes do autolink).
                handlePaste: (view, event) => {
                  const text = event.clipboardData?.getData('text/plain')?.trim() ?? '';
                  const ref = parseIntegrationUrl(text);
                  const { $from, empty } = view.state.selection;
                  const parent = $from.parent;
                  if (
                    !ref ||
                    !empty ||
                    parent.type.name !== 'paragraph' ||
                    parent.content.size > 0
                  ) {
                    return false;
                  }
                  // Cartão no lugar da linha vazia e o cursor numa linha nova logo abaixo.
                  const { schema } = view.state;
                  const card = schema.nodes['integrationLink']!.create({ url: ref.url });
                  const tr = view.state.tr.replaceWith($from.before(), $from.after(), [
                    card,
                    schema.nodes['paragraph']!.create(),
                  ]);
                  tr.setSelection(TextSelection.create(tr.doc, $from.before() + card.nodeSize + 1));
                  view.dispatch(tr.scrollIntoView());
                  return true;
                },
              },
            }),
          ],
        }),
      ];
    },
  });
}
