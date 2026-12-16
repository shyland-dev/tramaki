import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { BlameStamp, BlameView } from '@tramaki/shared';
import { blameBlocks, type BlameBlock, type BlameRange } from '@tramaki/shared/editor';

/** Cores dos autores, na ordem em que aparecem no texto (as mesmas oito do mapa, já validadas). */
const AUTHOR_COLORS = Array.from({ length: 8 }, (_, i) => `var(--tramaki-topic-${i + 1})`);
/** Autoria desconhecida e do nono autor em diante: cor neutra; o nome continua na legenda e na margem. */
const NEUTRAL_COLOR = 'var(--shy-color-text-muted)';

export interface BlameAuthor {
  key: string;
  type: BlameStamp['type'];
  id: string | null;
  name: string;
  color: string;
  /** Parte do texto (0 a 1) que é dele. */
  share: number;
}

/** Mesma pessoa, mesmo autor; o agente de uma pessoa é outro autor. */
export const authorKey = (stamp: BlameStamp): string =>
  stamp.type === 'user' ? `user:${stamp.id ?? ''}` : `${stamp.type}:${stamp.name}`;

/**
 * Autores do texto, do que mais escreveu ao que menos. `previous` mantém a cor de quem já estava na
 * tela: a atualização ao vivo não pode trocar as cores de lugar.
 */
export function blameAuthors(view: BlameView, previous: BlameAuthor[] = []): BlameAuthor[] {
  const size = new Map<string, number>();
  const stamps = new Map<string, BlameStamp>();
  let total = 0;
  for (let i = 0; i < view.runs.length; i += 2) {
    const stamp = view.stamps[view.runs[i + 1]!];
    if (!stamp) continue;
    const key = authorKey(stamp);
    stamps.set(key, stamps.get(key) ?? stamp);
    size.set(key, (size.get(key) ?? 0) + view.runs[i]!);
    total += view.runs[i]!;
  }
  const colors = new Map(
    previous.filter((author) => stamps.has(author.key)).map(({ key, color }) => [key, color]),
  );
  for (const [key, stamp] of stamps) {
    if (colors.has(key)) continue;
    const used = new Set(colors.values());
    const free = AUTHOR_COLORS.find((color) => !used.has(color));
    colors.set(key, stamp.type === 'unknown' || !free ? NEUTRAL_COLOR : free);
  }
  return [...stamps]
    .map(([key, stamp]) => ({
      key,
      type: stamp.type,
      id: stamp.id,
      name: stamp.name,
      color: colors.get(key)!,
      share: total ? size.get(key)! / total : 0,
    }))
    .sort((a, b) => b.share - a.share);
}

/** Linha da margem: um bloco (ou a linha inteira de uma tabela) e a edição mais recente dele. */
export interface BlameLine {
  /** Nó medido para alinhar a margem. */
  pos: number;
  ranges: BlameRange[];
  latest: BlameStamp;
  /** Outros autores no mesmo bloco, além do mais recente. */
  others: number;
}

/**
 * Linhas da margem. Células de uma linha de tabela viram uma só, e blocos seguidos com a mesma pessoa no
 * mesmo minuto também, como nas telas de git blame: a margem só fala quando muda.
 */
export function blameLines(doc: Node, blocks: BlameBlock[]): BlameLine[] {
  const rows: { pos: number; ranges: BlameRange[] }[] = [];
  for (const block of blocks) {
    const $pos = doc.resolve(block.from);
    let pos = block.from;
    for (let depth = $pos.depth; depth > 0; depth--)
      if ($pos.node(depth).type.name === 'tableRow') pos = $pos.before(depth);
    const last = rows.at(-1);
    if (last?.pos === pos) last.ranges.push(...block.ranges);
    else rows.push({ pos, ranges: [...block.ranges] });
  }
  const lines: BlameLine[] = [];
  for (const { pos, ranges } of rows) {
    // No mesmo minuto, o trecho mais adiante no texto.
    const latest = ranges
      .map((range) => range.stamp)
      .reduce((a, b) => ((b.at ?? '') >= (a.at ?? '') ? b : a));
    const others = new Set(ranges.map((range) => authorKey(range.stamp))).size - 1;
    const last = lines.at(-1);
    if (
      last &&
      !others &&
      !last.others &&
      authorKey(last.latest) === authorKey(latest) &&
      last.latest.at === latest.at
    )
      last.ranges.push(...ranges);
    else lines.push({ pos, ranges, latest, others });
  }
  return lines;
}

export interface BlameMarksOptions {
  blame: () => BlameView | null;
  color: (stamp: BlameStamp) => string;
  /** "Ana · 16/12/2026 14:32", mostrado ao parar o mouse. */
  title: (stamp: BlameStamp) => string;
  /** Autor em destaque (os outros ficam apagados), ou null. */
  focus: () => string | null;
  selected: () => { from: number; to: number } | null;
  pick: (range: BlameRange) => void;
  /** O documento ou as marcas mudaram: hora de refazer a margem. */
  rendered: (view: EditorView, blocks: BlameBlock[]) => void;
}

interface MarksState {
  blocks: BlameBlock[];
  decorations: DecorationSet;
}

export const blameMarksKey = new PluginKey<MarksState>('blameMarks');

/** Pinta cada trecho com a cor de quem o editou por último. Só para o documento de leitura. */
export function blameMarks(options: BlameMarksOptions): Extension {
  const build = (doc: Node): MarksState => {
    const blame = options.blame();
    const blocks = blame ? blameBlocks(doc, blame) : [];
    const focus = options.focus();
    const selected = options.selected();
    const decorations = blocks.flatMap((block) =>
      block.ranges.map((range) => {
        const classes = ['blame-mark', `blame-mark--${range.stamp.type}`];
        if (focus && authorKey(range.stamp) !== focus) classes.push('blame-mark--dim');
        if (selected && range.from < selected.to && range.to > selected.from)
          classes.push('blame-mark--selected');
        const attrs = {
          class: classes.join(' '),
          style: `--blame: ${options.color(range.stamp)}`,
          title: options.title(range.stamp),
        };
        return range.leaf
          ? Decoration.node(range.from, range.to, attrs)
          : Decoration.inline(range.from, range.to, attrs);
      }),
    );
    return { blocks, decorations: DecorationSet.create(doc, decorations) };
  };
  return Extension.create({
    name: 'blameMarks',
    addProseMirrorPlugins: () => [
      new Plugin<MarksState>({
        key: blameMarksKey,
        state: {
          init: (_, state) => build(state.doc),
          apply: (tr, value) =>
            tr.docChanged || tr.getMeta(blameMarksKey) ? build(tr.doc) : value,
        },
        props: {
          decorations: (state) => blameMarksKey.getState(state)?.decorations,
          handleClick: (view, pos) => {
            const range = blameMarksKey
              .getState(view.state)
              ?.blocks.flatMap((block) => block.ranges)
              .find((item) => pos >= item.from && pos <= item.to);
            if (range) options.pick(range);
            return false;
          },
        },
        view: (view) => {
          const notify = () =>
            options.rendered(view, blameMarksKey.getState(view.state)?.blocks ?? []);
          notify();
          return {
            update: (_, previous) => {
              if (blameMarksKey.getState(previous) !== blameMarksKey.getState(view.state)) notify();
            },
          };
        },
      }),
    ],
  });
}
