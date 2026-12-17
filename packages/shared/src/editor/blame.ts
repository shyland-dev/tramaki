import type { JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { LEAF_CHAR, type Blame, type BlameStamp, type DocumentText } from '../blame.ts';
import { editorSchema } from './document.ts';
import { YDOC_FIELD } from './yjs.ts';

/** Recebe cada pedaço do texto corrido, na ordem, com a posição dele no documento do ProseMirror. */
type Visit = (text: string, pos: number, leaf: string | null) => void;

/**
 * Percorre o documento na ordem do texto corrido da autoria. O server, o collab e a tela usam o mesmo
 * percurso: é ele que faz uma posição da autoria cair na palavra certa.
 */
function visitText(node: Node, start: number, visit: Visit): void {
  node.forEach((child, offset) => {
    const pos = start + offset;
    if (child.isText) visit(child.text!.replaceAll(LEAF_CHAR, ' '), pos, null);
    else if (child.isLeaf) visit(LEAF_CHAR, pos, leafKey(child));
    else {
      visitText(child, pos + 1, visit);
      if (child.isTextblock) visit('\n', pos + child.nodeSize - 1, null);
    }
  });
}

/** O que é o nó, sem o rótulo: renomear a página ou a pessoa citada não é editar o texto. */
function leafKey(node: Node): string {
  const attrs: Record<string, unknown> = { ...node.attrs };
  delete attrs['label'];
  return `${node.type.name}${JSON.stringify(attrs)}`;
}

/** Texto corrido de um documento (JSON do editor). */
export function documentText(content: unknown): DocumentText {
  const doc = Node.fromJSON(editorSchema(), content as JSONContent);
  const parts: string[] = [];
  const leaves: string[] = [];
  visitText(doc, 0, (text, _pos, leaf) => {
    parts.push(text);
    if (leaf !== null) leaves.push(leaf);
  });
  return { text: parts.join(''), leaves };
}

/**
 * Ida e volta entre o texto corrido e as posições do editor (âncoras dos comentários, ADR 0036).
 */
export class TextPositions {
  readonly text: string;
  private readonly parts: { start: number; length: number; pos: number }[] = [];

  constructor(doc: Node) {
    const texts: string[] = [];
    let start = 0;
    visitText(doc, 0, (text, pos) => {
      this.parts.push({ start, length: text.length, pos });
      texts.push(text);
      start += text.length;
    });
    this.text = texts.join('');
  }

  /** Posição no texto corrido de uma posição do editor (a seguinte, se cair entre dois blocos). */
  offsetAt(pos: number): number {
    const part = this.parts.find((item) => item.pos + item.length > pos);
    return part ? part.start + Math.max(0, pos - part.pos) : this.text.length;
  }

  /** Posições do editor do trecho [from, to), que não pode ser vazio. */
  range(from: number, to: number): { from: number; to: number } {
    return { from: this.posAt(from), to: this.posAt(to - 1) + 1 };
  }

  private posAt(offset: number): number {
    const part = this.parts.find((item) => item.start + item.length > offset)!;
    return part.pos + offset - part.start;
  }
}

/** Trecho do documento (posições do ProseMirror) com a mesma autoria, dentro de um bloco só. */
export interface BlameRange {
  from: number;
  to: number;
  stamp: BlameStamp;
  /** Nó sem texto (menção, link): a decoração é do nó, não de texto. */
  leaf: boolean;
}

/** Bloco (parágrafo, título, item, célula, divisória) com os trechos dele. */
export interface BlameBlock {
  /** Posição do nó do bloco. */
  from: number;
  to: number;
  ranges: BlameRange[];
}

/** Autoria nas posições do documento aberto no editor, bloco a bloco. Blocos sem texto ficam fora. */
export function blameBlocks(doc: Node, blame: Pick<Blame, 'stamps' | 'runs'>): BlameBlock[] {
  const blocks: BlameBlock[] = [];
  let ranges: BlameRange[] = [];
  let run = 0;
  let left = blame.runs[0] ?? 0;
  visitText(doc, 0, (text, pos, leaf) => {
    for (let done = 0; done < text.length;) {
      while (left === 0 && run < blame.runs.length) {
        run += 2;
        left = blame.runs[run] ?? 0;
      }
      if (left === 0) return; // autoria mais curta que o texto: o resto fica sem marca
      const step = Math.min(left, text.length - done);
      const stamp = blame.stamps[blame.runs[run + 1]!]!;
      if (text !== '\n' || leaf !== null) {
        const last = ranges.at(-1);
        const from = pos + done;
        if (last && !last.leaf && leaf === null && last.stamp === stamp && last.to === from)
          last.to = from + step;
        else ranges.push({ from, to: from + step, stamp, leaf: leaf !== null });
      }
      left -= step;
      done += step;
    }
    if (leaf !== null && doc.nodeAt(pos)!.isBlock) {
      // Divisória e cartão de integração: um bloco por si só, sem texto dentro.
      blocks.push({ from: pos, to: pos + 1, ranges });
      ranges = [];
    }
    if (text !== '\n' || leaf !== null) return;
    const $pos = doc.resolve(pos);
    if (pos === $pos.end()) {
      if (ranges.length) blocks.push({ from: $pos.before(), to: $pos.after(), ranges });
      ranges = [];
    }
  });
  return blocks;
}

/** Itens do Yjs que formam o texto corrido, na ordem: [início, tamanho, cliente, relógio]. */
type Segment = [start: number, length: number, client: number, clock: number];

/**
 * De que edição do Yjs veio cada posição do texto corrido. Cada item do Yjs guarda o cliente que o criou,
 * então isto não custa nada durante a digitação: só se lê na hora de gravar.
 */
export class YTextOrigins {
  private readonly segments: Segment[] = [];
  readonly length: number;

  constructor(doc: Y.Doc) {
    let at = 0;
    const push = (length: number, { client, clock }: Y.ID) => {
      this.segments.push([at, length, client, clock]);
      at += length;
    };
    const { nodes } = editorSchema();
    const visit = (parent: Y.XmlFragment | Y.XmlElement | Y.XmlText) => {
      for (let item = parent._start; item; item = item.right) {
        if (item.deleted) continue;
        const { content } = item;
        if (content instanceof Y.ContentString) push(content.str.length, item.id);
        else if (content instanceof Y.ContentEmbed) push(1, item.id);
        else if (content instanceof Y.ContentType) {
          const child = content.type;
          if (child instanceof Y.XmlText) visit(child);
          else if (child instanceof Y.XmlElement) {
            const type = nodes[child.nodeName];
            if (type?.isLeaf) push(1, item.id);
            else {
              visit(child);
              if (type?.isTextblock) push(1, item.id);
            }
          }
        }
      }
    };
    visit(doc.getXmlFragment(YDOC_FIELD));
    this.length = at;
  }

  /** Cliente e relógio de cada posição em [start, end). */
  *between(start: number, end: number): Generator<{ client: number; clock: number }> {
    let low = 0;
    let high = this.segments.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.segments[middle]![0] <= start) low = middle;
      else high = middle - 1;
    }
    for (let i = low; i < this.segments.length; i++) {
      const [from, length, client, clock] = this.segments[i]!;
      if (from >= end) return;
      for (let p = Math.max(start, from); p < Math.min(end, from + length); p++)
        yield { client, clock: clock + p - from };
    }
  }
}
