import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { findAnchor, type CommentThread } from '@tramaki/shared';
import { TextPositions } from '@tramaki/shared/editor';

/** Conversa achada no texto que está na tela. */
export interface CommentMark {
  id: string;
  from: number;
  to: number;
  count: number;
}

/** Conversas abertas que têm lugar no documento, na ordem do texto. */
export function locateThreads(doc: Node, threads: readonly CommentThread[]): CommentMark[] {
  const open = threads.filter((thread) => thread.anchor && !thread.resolved);
  if (!open.length) return [];
  const positions = new TextPositions(doc);
  return open
    .flatMap(({ id, anchor, comments }) => {
      const found = findAnchor(positions.text, anchor!);
      return found
        ? [{ id, count: comments.length, ...positions.range(found.from, found.to) }]
        : [];
    })
    .sort((a, b) => a.from - b.from);
}

const key = new PluginKey<DecorationSet>('comments');

/**
 * Realce dos comentários sobre o texto (ADR 0036). É só exibição: nada entra no documento nem no Yjs. A
 * tela cria um por editor, e o `PageComments` diz o que mostrar.
 */
export class CommentLayer {
  /** Ligados pelo `PageComments`. */
  pick: (id: string) => void = () => {};
  label: (count: number) => string = String;

  readonly extension = Extension.create({
    name: 'comments',
    addProseMirrorPlugins: () => [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          // Entre uma busca e outra, as marcas acompanham a digitação.
          apply: (tr, value) =>
            (tr.getMeta(key) as DecorationSet | undefined) ?? value.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ],
  });

  show(view: EditorView, marks: readonly CommentMark[], current: string | null): void {
    const { doc, tr } = view.state;
    const decorations = marks.flatMap((mark) => [
      Decoration.inline(mark.from, mark.to, {
        class: `tramaki-comment${mark.id === current ? ' tramaki-comment--current' : ''}`,
      }),
      Decoration.widget(mark.to, () => this.pin(mark), {
        key: `${mark.id}:${mark.count}`,
        side: 1,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
    ]);
    view.dispatch(tr.setMeta(key, DecorationSet.create(doc, decorations)));
  }

  /** Botão no fim do trecho: clicar no texto continua só pondo o cursor. */
  private pin({ id, count }: CommentMark): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tramaki-comment-pin';
    button.dataset['thread'] = id;
    button.textContent = String(count);
    button.setAttribute('aria-label', this.label(count));
    button.addEventListener('click', () => this.pick(id));
    return button;
  }
}
