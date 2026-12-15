import type { JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { parseIntegrationUrl } from '../integration.ts';
import { parseDocument } from './document.ts';
import { editorExtensions } from './extensions.ts';

let manager: MarkdownManager | undefined;

const INLINE = new Set(['text', 'hardBreak', 'pageLink']);
// Nós cujo conteúdo é só de blocos: inline solto dentro deles vira parágrafo.
const BLOCK_CONTAINERS = new Set(['doc', 'blockquote', 'listItem', 'tableCell', 'tableHeader']);
const TABLE_CELLS = new Set(['tableCell', 'tableHeader']);
const PAGE_LINK = /\[\[((?:\\.|[^\]\\|])+)\]\]/g;

/**
 * Converte Markdown (o que os agentes de IA escrevem) no documento do editor. Mesmo formato do
 * `toMarkdown`: `[[Título]]` vira link para a página com esse título; `resolvePage` devolve o id
 * dela (ou null, e o texto fica como está). HTML não é interpretado: fica como texto.
 * Lança erro se o resultado não couber no schema do editor.
 */
export function fromMarkdown(
  markdown: string,
  resolvePage: (title: string) => string | null = () => null,
): JSONContent {
  manager ??= new MarkdownManager({ extensions: editorExtensions });
  const parsed = manager.parse(markdown) as JSONContent;
  const doc = normalize(parsed, resolvePage);
  doc.content = (doc.content ?? []).map(integrationLink);
  if (!doc.content?.length) doc.content = [{ type: 'paragraph' }];
  return parseDocument(doc);
}

function normalize(node: JSONContent, resolvePage: (title: string) => string | null): JSONContent {
  let content = (node.content ?? []).flatMap((child) =>
    child.type === 'text' ? pageLinks(child, resolvePage) : [normalize(child, resolvePage)],
  );
  if (BLOCK_CONTAINERS.has(node.type ?? '')) content = wrapInline(content);
  // Célula vazia (`|  |`) perde o parágrafo vazio acima, mas o schema exige um bloco nela.
  if (TABLE_CELLS.has(node.type ?? '') && !content.length) content = [{ type: 'paragraph' }];
  return { ...node, content };
}

/**
 * Parágrafo do topo com só a URL de uma issue ou PR vira link vivo (ADR 0019), como ao colar no
 * editor: é o mesmo formato do `toMarkdown`, então o vaivém com agentes não perde o cartão.
 */
function integrationLink(node: JSONContent): JSONContent {
  const only = node.type === 'paragraph' && node.content?.length === 1 ? node.content[0] : null;
  const parsed = only?.type === 'text' && only.text ? parseIntegrationUrl(only.text) : null;
  return parsed ? { type: 'integrationLink', attrs: { url: parsed.url } } : node;
}

/** Sequências de nós inline num contêiner de blocos viram um parágrafo; parágrafos vazios saem. */
function wrapInline(content: JSONContent[]): JSONContent[] {
  const result: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    if (run.length) result.push({ type: 'paragraph', content: run });
    run = [];
  };
  for (const child of content) {
    if (INLINE.has(child.type ?? '')) {
      run.push(child);
      continue;
    }
    flush();
    if (child.type === 'paragraph' && !child.content?.length) continue;
    result.push(child);
  }
  flush();
  return result;
}

/** Quebra um nó de texto nos `[[Título]]` que apontam para páginas existentes. */
function pageLinks(
  node: JSONContent,
  resolvePage: (title: string) => string | null,
): JSONContent[] {
  const text = node.text ?? '';
  if (node.marks?.some((mark) => mark.type === 'code') || !text.includes('[[')) return [node];
  const result: JSONContent[] = [];
  let last = 0;
  for (const match of text.matchAll(PAGE_LINK)) {
    const label = match[1]!.replace(/\\(.)/g, '$1');
    const pageId = resolvePage(label);
    if (!pageId) continue;
    if (match.index > last) result.push({ ...node, text: text.slice(last, match.index) });
    result.push({ type: 'pageLink', attrs: { pageId, label } });
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({ ...node, text: text.slice(last) });
  return result;
}
