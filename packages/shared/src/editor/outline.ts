import type { JSONContent } from '@tiptap/core';

/** Resumo de um documento para o índice do workspace: primeiro parágrafo e os títulos internos. */
export interface DocumentOutline {
  summary: string;
  headings: { level: number; text: string }[];
}

/** Tamanho máximo do resumo (em caracteres). */
export const SUMMARY_MAX = 280;

/** Texto corrido de um nó (links entre páginas viram o título guardado no rótulo). */
function textOf(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'pageLink') return String(node.attrs?.['label'] ?? '');
  if (node.type === 'mention') return `@${String(node.attrs?.['label'] ?? '')}`;
  if (node.type === 'hardBreak') return ' ';
  return (node.content ?? []).map(textOf).join('');
}

/**
 * Primeiro parágrafo com texto (fora de tabelas e blocos de código) e todos os títulos, em ordem.
 * Serve para pessoas e agentes entenderem a página sem abrir o documento inteiro.
 */
export function outlineOf(doc: JSONContent): DocumentOutline {
  let summary = '';
  const headings: DocumentOutline['headings'] = [];
  const visit = (node: JSONContent) => {
    if (node.type === 'heading') {
      const text = textOf(node).trim();
      if (text) headings.push({ level: Number(node.attrs?.['level'] ?? 1), text });
      return;
    }
    if (node.type === 'table' || node.type === 'codeBlock') return;
    if (node.type === 'paragraph') {
      if (!summary) summary = textOf(node).replace(/\s+/g, ' ').trim();
      return;
    }
    node.content?.forEach(visit);
  };
  visit(doc);
  if (summary.length > SUMMARY_MAX) summary = `${summary.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
  return { summary, headings };
}
