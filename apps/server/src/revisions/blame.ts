import { and, asc, desc, eq, gt, inArray, isNotNull, lte, schema } from '@tramaki/db';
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
  type RevisionOrigin,
} from '@tramaki/shared';
import { documentText, yUpdatesToDocument } from '@tramaki/shared/editor';
import type { DbOrTx } from '../audit/audit.js';

const { collabSession, revision, user } = schema;

/** Um texto e quem escreveu cada trecho dele. */
export interface Authored {
  text: DocumentText;
  blame: Blame;
}

/** Quantas revisões sem autoria gravada são refeitas, no máximo, ao abrir uma página antiga. */
const MAX_REPLAY = 30;

/**
 * Autoria de uma revisão (ADR 0029). As novas já nascem com ela. Nas antigas, é refeita comparando as
 * revisões em sequência, a partir da última que tem autoria gravada: revisões são imutáveis, então o
 * resultado não é gravado nelas.
 */
export async function revisionBlame(
  db: DbOrTx,
  pageId: string,
  number: number,
): Promise<Authored | null> {
  const [stored] = await db
    .select({ number: revision.number })
    .from(revision)
    .where(
      and(eq(revision.pageId, pageId), lte(revision.number, number), isNotNull(revision.blame)),
    )
    .orderBy(desc(revision.number))
    .limit(1);
  const first = Math.max(stored?.number ?? 1, number - MAX_REPLAY + 1);
  let current: Authored | null = null;
  let previousAt: Date | null = null;
  // Uma de cada vez: documentos grandes não ficam todos na memória.
  for (let n = first; n <= number; n++) {
    const [row] = await db
      .select({
        content: revision.contentJson,
        blame: revision.blame,
        origin: revision.origin,
        createdBy: revision.createdBy,
        createdAt: revision.createdAt,
      })
      .from(revision)
      .where(and(eq(revision.pageId, pageId), eq(revision.number, n)))
      .limit(1);
    if (!row) continue;
    const text = documentText(row.content);
    if (row.blame && blameCovers(row.blame, text)) current = { text, blame: row.blame };
    else if (!current && n > 1)
      // Começou no meio da história: não dá para saber quem escreveu o que veio antes.
      current = { text, blame: wholeBlame(text, UNKNOWN_STAMP) };
    else {
      const stamp = await revisionAuthor(db, pageId, row, previousAt);
      current = {
        text,
        blame: carryBlame(
          current ?? { text: EMPTY_TEXT, blame: { stamps: [], runs: [] } },
          text,
          () => stamp,
        ),
      };
    }
    previousAt = row.createdAt;
  }
  return current;
}

/**
 * Autor de uma revisão antiga. A de sessão ao vivo foi criada por quem pediu a publicação, que pode não
 * ter escrito nada: só é de alguém se uma única pessoa editou as sessões dela.
 */
async function revisionAuthor(
  db: DbOrTx,
  pageId: string,
  row: { origin: RevisionOrigin; createdBy: string | null; createdAt: Date },
  previousAt: Date | null,
): Promise<BlameStamp> {
  if (row.origin === 'mcp')
    return blameStamp({ type: 'agent', id: row.createdBy, name: '' }, row.createdAt);
  if (row.origin !== 'session')
    return blameStamp({ type: 'user', id: row.createdBy, name: '' }, row.createdAt);
  const editor = await soleEditor(db, pageId, previousAt, row.createdAt);
  return editor
    ? blameStamp({ type: 'user', id: editor, name: '' }, row.createdAt)
    : { ...UNKNOWN_STAMP, at: row.createdAt.toISOString() };
}

/** A única pessoa que editou as sessões da página no período, ou null se foi mais de uma. */
async function soleEditor(
  db: DbOrTx,
  pageId: string,
  after: Date | null,
  until: Date,
): Promise<string | null> {
  const rows = await db
    .select({ editorIds: collabSession.editorIds })
    .from(collabSession)
    .where(
      and(
        eq(collabSession.pageId, pageId),
        lte(collabSession.createdAt, until),
        after ? gt(collabSession.updatedAt, after) : undefined,
      ),
    )
    .orderBy(asc(collabSession.createdAt));
  const editors = new Set(rows.flatMap((row) => row.editorIds));
  return editors.size === 1 ? [...editors][0]! : null;
}

/** O que está no Staging agora e de onde veio. */
export interface StagingAuthored extends Authored {
  content: Record<string, unknown>;
  /** Revisão de onde o conteúdo veio, ou null quando é o rascunho de uma sessão. */
  revisionNumber: number | null;
}

/**
 * Conteúdo atual do Staging com a autoria: o rascunho da sessão mais recente, se for mais novo que a
 * última revisão (ADR 0008), senão a revisão. Null se a página ainda não tem conteúdo.
 */
export async function stagingBlame(db: DbOrTx, pageId: string): Promise<StagingAuthored | null> {
  const [head] = await db
    .select({
      number: revision.number,
      content: revision.contentJson,
      createdAt: revision.createdAt,
    })
    .from(revision)
    .where(eq(revision.pageId, pageId))
    .orderBy(desc(revision.number))
    .limit(1);
  const [draft] = await db
    .select({
      ydoc: collabSession.ydoc,
      content: collabSession.contentJson,
      blame: collabSession.blame,
      updatedAt: collabSession.updatedAt,
    })
    .from(collabSession)
    .where(eq(collabSession.pageId, pageId))
    .orderBy(desc(collabSession.createdAt))
    .limit(1);
  if (draft?.ydoc && (!head || draft.updatedAt >= head.createdAt)) {
    const content = (draft.content ?? yUpdatesToDocument([draft.ydoc])) as Record<string, unknown>;
    const text = documentText(content);
    if (draft.blame && blameCovers(draft.blame, text))
      return { content, text, blame: draft.blame, revisionNumber: null };
    // Rascunho de antes da autoria: o que mudou desde a última revisão.
    const base = head ? await revisionBlame(db, pageId, head.number) : null;
    const editor = await soleEditor(db, pageId, head?.createdAt ?? null, draft.updatedAt);
    const stamp = editor
      ? blameStamp({ type: 'user', id: editor, name: '' }, draft.updatedAt)
      : { ...UNKNOWN_STAMP, at: draft.updatedAt.toISOString() };
    const blame = carryBlame(
      base ?? { text: EMPTY_TEXT, blame: { stamps: [], runs: [] } },
      text,
      () => stamp,
    );
    return { content, text, blame, revisionNumber: null };
  }
  if (!head) return null;
  const authored = await revisionBlame(db, pageId, head.number);
  return (
    authored && {
      ...authored,
      content: head.content as Record<string, unknown>,
      revisionNumber: head.number,
    }
  );
}

/** Carimbos com o nome atual das pessoas. Conta excluída fica sem id e sem nome, como no histórico. */
export async function namedStamps(db: DbOrTx, stamps: BlameStamp[]): Promise<BlameStamp[]> {
  const ids = [...new Set(stamps.flatMap((stamp) => stamp.id ?? []))];
  const people = ids.length
    ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
    : [];
  const names = new Map(people.map((person) => [person.id, person.name]));
  return stamps.map((stamp) => {
    const name = stamp.id === null ? undefined : names.get(stamp.id);
    return {
      ...stamp,
      id: name === undefined ? null : stamp.id,
      name: stamp.type === 'user' ? (name ?? '') : stamp.name,
    };
  });
}
