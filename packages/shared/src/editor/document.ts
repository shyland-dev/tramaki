import { getSchema, type JSONContent } from '@tiptap/core';
import { Node, type Schema } from '@tiptap/pm/model';
import { editorExtensions } from './extensions.ts';

let schema: Schema | undefined;

/** Schema ProseMirror das extensões do editor (criado uma vez). */
export function editorSchema(): Schema {
  schema ??= getSchema(editorExtensions);
  return schema;
}

/** Documento vazio, usado quando a página ainda não tem revisão. */
export const EMPTY_DOCUMENT: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };

/**
 * Valida um documento contra o schema do editor e devolve o JSON normalizado.
 * Lança erro se houver nó ou mark desconhecido, ou estrutura inválida (ex.: heading dentro de texto).
 */
export function parseDocument(json: unknown): JSONContent {
  const node = Node.fromJSON(editorSchema(), json as Record<string, unknown>);
  node.check();
  if (node.type.name !== 'doc') throw new Error('O documento precisa ter "doc" na raiz.');
  return node.toJSON() as JSONContent;
}
