import type { JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYDoc, yDocToProsemirrorJSON } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { editorSchema, parseDocument } from './document.ts';

/** Campo do Y.Doc onde o editor guarda o documento (o padrão da extensão Collaboration do Tiptap). */
export const YDOC_FIELD = 'default';

/** Estado Yjs inicial de uma sessão, a partir do documento de uma revisão. */
export function documentToYUpdate(doc: object): Uint8Array {
  return Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(editorSchema(), doc, YDOC_FIELD));
}

/**
 * Documento (JSON do ProseMirror, validado pelo schema) a partir de atualizações Yjs.
 * As atualizações se juntam sem conflito, em qualquer ordem: é o mesmo merge do tempo real.
 */
export function yUpdatesToDocument(updates: Uint8Array[]): JSONContent {
  const doc = new Y.Doc();
  for (const update of updates) Y.applyUpdate(doc, update);
  const json = yDocToProsemirrorJSON(doc, YDOC_FIELD);
  doc.destroy();
  return parseDocument(json);
}
