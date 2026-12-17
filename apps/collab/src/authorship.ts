import {
  EMPTY_TEXT,
  UNKNOWN_STAMP,
  blameCovers,
  blameStamp,
  carryBlame,
  wholeBlame,
  type Blame,
  type BlameStamp,
  type DocumentText,
} from '@tramaki/shared';
import { YDOC_FIELD, YTextOrigins, documentText, yUpdatesToDocument } from '@tramaki/shared/editor';
import * as Y from 'yjs';

/** Faixa de relógios de um cliente Yjs que chegou pela conexão de `userId`. */
interface Arrival {
  from: number;
  to: number;
  userId: string;
}

/**
 * Autoria do documento de uma sessão ao vivo (ADR 0029). A cada edição só anota de qual conexão
 * autenticada ela veio; a conta de quem escreveu cada palavra é feita ao gravar o rascunho, comparando
 * com o texto da gravação anterior. Vale a conexão, não o que o navegador diz: ninguém assina por outro.
 */
export class Authorship {
  private text: DocumentText;
  private blame: Blame;
  /** O que chegou desde a última gravação, por cliente Yjs, em ordem de relógio. */
  private arrivals = new Map<number, Arrival[]>();
  private lastEditor: string | null = null;

  constructor(document: Y.Doc, blame: Blame | null) {
    this.text = textOf(document);
    this.blame =
      blame && blameCovers(blame, this.text) ? blame : wholeBlame(this.text, UNKNOWN_STAMP);
  }

  /** Anota que `update` chegou pela conexão de `userId`. */
  record(update: Uint8Array, userId: string): void {
    this.lastEditor = userId;
    const { from, to } = Y.parseUpdateMeta(update);
    for (const [client, end] of to) {
      const start = from.get(client) ?? 0;
      if (end <= start) continue;
      const list = this.arrivals.get(client) ?? [];
      const last = list.at(-1);
      if (last && last.userId === userId && last.to === start) last.to = end;
      else list.push({ from: start, to: end, userId });
      this.arrivals.set(client, list);
    }
  }

  /**
   * Fecha a conta do que chegou até aqui e devolve a autoria de `content` (o documento gravado). Se algo
   * der errado, devolve null: o texto da pessoa é salvo de qualquer jeito.
   */
  settle(document: Y.Doc, content: unknown, now = new Date()): Blame | null {
    try {
      return this.compute(document, content, now);
    } catch (error) {
      console.error('collab: não deu para calcular a autoria:', String(error));
      return null;
    }
  }

  private compute(document: Y.Doc, content: unknown, now: Date): Blame {
    const text = documentText(content);
    const stamps = new Map<string, BlameStamp>();
    const stampOf = (userId: string | null) => {
      if (!userId) return UNKNOWN_STAMP;
      let stamp = stamps.get(userId);
      if (!stamp) {
        stamp = blameStamp({ type: 'user', id: userId, name: '' }, now);
        stamps.set(userId, stamp);
      }
      return stamp;
    };
    const origins = new YTextOrigins(document);
    // O documento gravado passa pelo schema do editor; se algo foi descartado, as posições não batem.
    const aligned = origins.length === text.text.length;
    this.blame = carryBlame({ text: this.text, blame: this.blame }, text, (start, end) => {
      if (aligned)
        for (const { client, clock } of origins.between(start, end)) {
          const userId = this.authorOf(client, clock);
          if (userId) return stampOf(userId);
        }
      // Palavra que mudou só por letras apagadas: de quem editou por último.
      return stampOf(this.lastEditor);
    });
    this.text = text;
    this.arrivals = new Map();
    return this.blame;
  }

  private authorOf(client: number, clock: number): string | null {
    const found = this.arrivals
      .get(client)
      ?.find((arrival) => clock >= arrival.from && clock < arrival.to);
    return found?.userId ?? null;
  }
}

/** Texto de onde a sessão parte. Página nova não tem nem o primeiro parágrafo: o navegador o cria. */
function textOf(document: Y.Doc): DocumentText {
  if (!document.getXmlFragment(YDOC_FIELD).length) return EMPTY_TEXT;
  try {
    return documentText(yUpdatesToDocument([Y.encodeStateAsUpdate(document)]));
  } catch (error) {
    // A autoria não pode impedir ninguém de abrir a página.
    console.error('collab: não deu para ler o texto inicial da autoria:', String(error));
    return EMPTY_TEXT;
  }
}
