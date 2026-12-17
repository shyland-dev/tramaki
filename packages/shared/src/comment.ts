import { z } from 'zod';
import { LEAF_CHAR } from './blame.ts';

/** Texto guardado antes e depois do trecho, para achar o lugar quando ele se repete ou muda. */
const CONTEXT = 32;
export const MAX_COMMENT_QUOTE = 1000;
export const MAX_COMMENT_BODY = 2000;

/**
 * Onde o comentário está preso (ADR 0036): o trecho citado e o que havia em volta, no texto corrido da
 * página. Fica fora do documento, que continua igual, e serve para o rascunho e para o Publicado.
 */
export const commentAnchorSchema = z.object({
  quote: z.string().min(1).max(MAX_COMMENT_QUOTE),
  prefix: z.string().max(CONTEXT),
  suffix: z.string().max(CONTEXT),
  /** Posição do trecho quando foi comentado: desempata repetições. */
  start: z.int().min(0),
});
export type CommentAnchor = z.infer<typeof commentAnchorSchema>;

const body = z
  .string()
  .trim()
  .min(1, 'Escreva o comentário')
  .max(MAX_COMMENT_BODY, `O comentário tem no máximo ${MAX_COMMENT_BODY} caracteres`);

/** Comentário novo: preso a um trecho ou, sem `anchor`, na página inteira. */
export const commentCreateSchema = z.object({
  body,
  anchor: commentAnchorSchema.nullable().default(null),
});
export type CommentCreate = z.infer<typeof commentCreateSchema>;

export const commentReplySchema = z.object({ body });
export const commentResolveSchema = z.object({ resolved: z.boolean() });

export interface PageComment {
  id: string;
  /** `id` null: a conta foi excluída. */
  author: { id: string | null; name: string };
  /** Texto puro, com menções `@[Nome]`. */
  body: string;
  createdAt: string;
}

export interface CommentThread {
  id: string;
  anchor: CommentAnchor | null;
  /** Quem resolveu e quando; null = aberta. */
  resolved: { by: string; at: string } | null;
  comments: PageComment[];
}

/** Âncora do trecho [from, to) do texto corrido, sem espaços nas pontas; null se não sobrar nada. */
export function anchorOf(text: string, from: number, to: number): CommentAnchor | null {
  const selected = text.slice(from, to);
  const start = from + selected.length - selected.trimStart().length;
  const quote = selected.trim().slice(0, MAX_COMMENT_QUOTE).trimEnd();
  if (!quote) return null;
  const end = start + quote.length;
  return {
    quote,
    prefix: text.slice(Math.max(0, start - CONTEXT), start),
    suffix: text.slice(end, end + CONTEXT),
    start,
  };
}

/** Trecho curto e contexto mínimo para confiar numa repetição ou num trecho editado. */
const SHORT_QUOTE = 12;
const MIN_CONTEXT = 6;

/** Onde o trecho está no texto de agora, mesmo que tenha sido editado; null se sumiu. */
export function findAnchor(
  text: string,
  anchor: CommentAnchor,
): { from: number; to: number } | null {
  const { quote, prefix, suffix, start } = anchor;
  let best: { from: number; context: number; distance: number } | null = null;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const context =
      commonEnd(text.slice(Math.max(0, at - CONTEXT), at), prefix) +
      commonStart(text.slice(at + quote.length, at + quote.length + CONTEXT), suffix);
    const distance = Math.abs(at - start);
    if (!best || context > best.context || (context === best.context && distance < best.distance))
      best = { from: at, context, distance };
  }
  const needed = Math.min(MIN_CONTEXT, prefix.length + suffix.length);
  if (best && (quote.length >= SHORT_QUOTE || best.context >= needed))
    return { from: best.from, to: best.from + quote.length };
  return between(text, anchor);
}

/** O trecho foi editado, mas o que havia antes e depois continua lá: fica com o que está no meio. */
function between(
  text: string,
  { quote, prefix, suffix, start }: CommentAnchor,
): { from: number; to: number } | null {
  const before = prefix.slice(-CONTEXT / 2);
  const after = suffix.slice(0, CONTEXT / 2);
  if (before.trim().length < MIN_CONTEXT || after.trim().length < MIN_CONTEXT) return null;
  const longest = quote.length * 2 + 60;
  let found: { from: number; to: number } | null = null;
  for (let at = text.indexOf(before); at >= 0; at = text.indexOf(before, at + 1)) {
    const from = at + before.length;
    const to = text.indexOf(after, from);
    if (to < 0) break;
    if (!text.slice(from, to).trim() || to - from > longest) continue;
    if (!found || Math.abs(from - start) < Math.abs(found.from - start)) found = { from, to };
  }
  return found;
}

function commonStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function commonEnd(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

/** Trecho para mostrar na tela: uma linha só, sem o caractere dos nós sem texto (menções, links). */
export function quoteText(quote: string): string {
  return quote.replaceAll(LEAF_CHAR, '…').replace(/\s+/g, ' ').trim();
}
