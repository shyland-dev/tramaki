import type { JSONContent } from '@tiptap/core';

/** `[[Título]]` no texto; `\` escapa o caractere seguinte, como no `toMarkdown`. */
export const PAGE_LINK_TEXT = /\[\[((?:\\.|[^\]\\|])+)\]\]/g;

/** Tira os escapes do nome capturado em `[[Título]]` ou `@[Nome]`. */
export const unescapeLabel = (label: string): string => label.replace(/\\(.)/g, '$1');

/**
 * Quebra um nó de texto nos trechos de `pattern` (`[[Título]]`, `@[Nome]`) que `toNode` reconhece;
 * os outros continuam texto. Código inline não muda.
 */
export function replaceInText(
  node: JSONContent,
  pattern: RegExp,
  toNode: (label: string) => JSONContent | null,
): JSONContent[] {
  if (node.type !== 'text' || node.marks?.some((mark) => mark.type === 'code')) return [node];
  const text = node.text ?? '';
  const result: JSONContent[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const replacement = toNode(unescapeLabel(match[1]!));
    if (!replacement) continue;
    if (match.index > last) result.push({ ...node, text: text.slice(last, match.index) });
    result.push(replacement);
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({ ...node, text: text.slice(last) });
  return result;
}
