import { diffArrays } from 'diff';
import type { DocumentJson } from './revision.ts';

/**
 * Autoria do texto, como um "git blame" (ADR 0029): quem mexeu por último em cada trecho, até o nível da
 * palavra. Não é histórico: de cada palavra fica só a última edição.
 */

/** Lugar, no texto, de um nó sem texto (menção, link de página, quebra de linha, divisória). */
export const LEAF_CHAR = '￼';

/** Texto corrido de um documento: uma posição por caractere, por nó sem texto e por fim de bloco. */
export interface DocumentText {
  text: string;
  /** O que é cada `LEAF_CHAR` do texto, na ordem (trocar uma menção por outra conta como edição). */
  leaves: string[];
}

export const EMPTY_TEXT: DocumentText = { text: '', leaves: [] };

/** Quem e quando. `unknown`: texto de antes do registro de autoria, sem como saber. */
export interface BlameStamp {
  type: 'user' | 'agent' | 'system' | 'unknown';
  id: string | null;
  /** Só de agentes e do sistema; o nome de pessoas vem da conta na hora de ler. */
  name: string;
  /** Minuto da edição (ISO), ou null se não se sabe. */
  at: string | null;
}

/** Autoria compacta: `runs` são pares [tamanho, índice em `stamps`] que cobrem o texto todo, em ordem. */
export interface Blame {
  stamps: BlameStamp[];
  runs: number[];
}

/** Autoria de um documento para a tela, com o nome atual das pessoas (null = conta excluída). */
export interface BlameView {
  content: DocumentJson;
  /** Revisão lida, ou null quando é o rascunho. */
  revisionNumber: number | null;
  stamps: BlameStamp[];
  runs: number[];
}

export const UNKNOWN_STAMP: BlameStamp = { type: 'unknown', id: null, name: '', at: null };

/** Carimbo de quem edita agora, arredondado para o minuto (edições seguidas viram um trecho só). */
export function blameStamp(
  actor: { type: 'user' | 'agent' | 'system'; id: string | null; name: string },
  when: Date,
): BlameStamp {
  const at = new Date(Math.floor(when.getTime() / 60_000) * 60_000).toISOString();
  return { type: actor.type, id: actor.id, name: actor.type === 'user' ? '' : actor.name, at };
}

/** Junta trechos em sequência numa `Blame`, sem repetir carimbo nem deixar trechos vizinhos iguais. */
class BlameBuilder {
  private readonly stamps: BlameStamp[] = [];
  private readonly index = new Map<string, number>();
  private readonly runs: number[] = [];

  add(length: number, stamp: BlameStamp): void {
    if (length <= 0) return;
    const key = JSON.stringify([stamp.type, stamp.id, stamp.name, stamp.at]);
    let at = this.index.get(key);
    if (at === undefined) {
      at = this.stamps.push(stamp) - 1;
      this.index.set(key, at);
    }
    if (this.runs.length && this.runs.at(-1) === at) this.runs[this.runs.length - 2]! += length;
    else this.runs.push(length, at);
  }

  build(): Blame {
    return { stamps: this.stamps, runs: this.runs };
  }
}

/** O texto inteiro com um carimbo só. */
export function wholeBlame(text: DocumentText, stamp: BlameStamp): Blame {
  const builder = new BlameBuilder();
  builder.add(text.text.length, stamp);
  return builder.build();
}

/** A autoria cobre exatamente este texto? (Dado velho ou corrompido não pode pintar o trecho errado.) */
export function blameCovers(blame: Blame, text: DocumentText): boolean {
  let total = 0;
  for (let i = 0; i < blame.runs.length; i += 2) {
    if (!blame.stamps[blame.runs[i + 1]!]) return false;
    total += blame.runs[i]!;
  }
  return total === text.text.length;
}

/** Palavras, espaços, fins de bloco e sinais; um nó sem texto entra com o que ele é. */
function tokenize({ text, leaves }: DocumentText): string[] {
  let leaf = 0;
  return (text.match(/[\p{L}\p{N}\p{M}_]+|[^\S\n]+|[^]/gu) ?? []).map((token) =>
    token === LEAF_CHAR ? LEAF_CHAR + (leaves[leaf++] ?? '') : token,
  );
}

const lengthOf = (token: string) => (token.startsWith(LEAF_CHAR) ? 1 : token.length);
const lengthOfAll = (tokens: string[]) => tokens.reduce((sum, token) => sum + lengthOf(token), 0);
const hasWord = (tokens: string[]) =>
  tokens.some((token) => /[\p{L}\p{N}]/u.test(token) || token.startsWith(LEAF_CHAR));

/** Acima disto o diff para e o miolo alterado vai inteiro para quem editou: custo sempre limitado. */
const DIFF_LIMITS = { maxEditLength: 4000, timeout: 300 };

/** Quem escreveu as posições [start, end) do texto novo. */
export type AuthorOf = (start: number, end: number) => BlameStamp;

/**
 * Leva a autoria de um texto para o seguinte: palavra que continua fica com quem tinha, palavra nova é de
 * quem editou. Compara só o miolo entre o começo e o fim iguais, então uma edição pequena num documento
 * grande custa quase nada.
 */
export function carryBlame(
  before: { text: DocumentText; blame: Blame },
  after: DocumentText,
  author: AuthorOf,
): Blame {
  const previous = blameCovers(before.blame, before.text)
    ? before.blame
    : wholeBlame(before.text, UNKNOWN_STAMP);
  const a = tokenize(before.text);
  const b = tokenize(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;

  const builder = new BlameBuilder();
  // Posição nos dois textos e o trecho da autoria antiga onde `from` está.
  let from = 0;
  let to = 0;
  let run = 0;
  let runEnd = previous.runs[0] ?? 0;
  const keep = (length: number) => {
    to += length;
    while (length > 0) {
      while (runEnd <= from) {
        run += 2;
        runEnd += previous.runs[run]!;
      }
      const step = Math.min(length, runEnd - from);
      builder.add(step, previous.stamps[previous.runs[run + 1]!]!);
      from += step;
      length -= step;
    }
  };
  const write = (tokens: string[]) => {
    // Palavra por palavra: numa sessão, pessoas diferentes escrevem em pontos vizinhos.
    for (const token of tokens) {
      const length = lengthOf(token);
      builder.add(length, author(to, to + length));
      to += length;
    }
  };

  keep(lengthOfAll(a.slice(0, head)));
  const oldMiddle = a.slice(head, a.length - tail);
  const newMiddle = b.slice(head, b.length - tail);
  const parts =
    oldMiddle.length && newMiddle.length
      ? diffArrays(oldMiddle, newMiddle, DIFF_LIMITS)
      : undefined;
  if (parts) {
    parts.forEach((part, i) => {
      if (part.added) write(part.value);
      else if (part.removed) from += lengthOfAll(part.value);
      // Só espaço ou vírgula em comum entre duas partes novas: é da frase nova, não da antiga.
      else if (!hasWord(part.value) && touchesAdded(parts, i)) {
        write(part.value);
        from += lengthOfAll(part.value);
      } else keep(lengthOfAll(part.value));
    });
  } else {
    write(newMiddle);
    from += lengthOfAll(oldMiddle);
  }
  keep(lengthOfAll(a.slice(a.length - tail)));
  return builder.build();
}

/** Há texto novo dos dois lados do trecho `i` do diff, antes do próximo trecho igual? */
function touchesAdded(parts: { added?: boolean; removed?: boolean }[], i: number): boolean {
  const side = (step: number) => {
    for (let j = i + step; parts[j]?.added || parts[j]?.removed; j += step)
      if (parts[j]!.added) return true;
    return false;
  };
  return side(-1) && side(1);
}
