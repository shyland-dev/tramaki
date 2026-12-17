import type { JSONContent } from '@tiptap/core';

/**
 * Cópia do documento para quem não tem conta (ADR 0041): links para páginas do workspace viram texto,
 * e menções ficam só com o nome, sem o id da pessoa.
 */
export function publicDocument(doc: JSONContent): JSONContent {
  if (doc.type === 'pageLink')
    return {
      type: 'text',
      text: String(doc.attrs?.['label'] || 'Página'),
      ...(doc.marks && { marks: doc.marks }),
    };
  if (doc.type === 'mention') return { ...doc, attrs: { ...doc.attrs, userId: null } };
  return doc.content ? { ...doc, content: doc.content.map(publicDocument) } : doc;
}
