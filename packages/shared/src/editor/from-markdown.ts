import { Node, type JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { attachmentIdOf } from '../attachment.ts';
import { parseIntegrationUrl } from '../integration.ts';
import { parseDocument } from './document.ts';
import { editorExtensions } from './extensions.ts';
import { PAGE_LINK_TEXT, replaceInText } from './text-nodes.ts';

let manager: MarkdownManager | undefined;

/** `![alt](url)` como o parser entrega; `withImages` troca pelo nó do editor, que é de bloco. */
const MarkdownImage = Node.create({
  name: 'markdownImage',
  group: 'inline',
  inline: true,
  atom: true,
  markdownTokenName: 'image',
  parseMarkdown: (token) => ({
    type: 'markdownImage',
    attrs: { href: String(token['href'] ?? ''), alt: token.text ?? '' },
  }),
});

const INLINE = new Set(['text', 'hardBreak', 'pageLink', 'mention', 'markdownImage']);
// Nós cujo conteúdo é só de blocos: inline solto dentro deles vira parágrafo.
const BLOCK_CONTAINERS = new Set([
  'doc',
  'blockquote',
  'listItem',
  'taskItem',
  'tableCell',
  'tableHeader',
]);
const LIST_ITEMS = new Set(['listItem', 'taskItem']);
const TABLE_CELLS = new Set(['tableCell', 'tableHeader']);
const MENTION = /@\[((?:\\.|[^[\]\\])+)\]/g;

/**
 * Converte Markdown (o que os agentes de IA escrevem) no documento do editor. Mesmo formato do
 * `toMarkdown`: `[[Título]]` vira link para a página com esse título; `resolvePage` devolve o id
 * dela (ou null, e o texto fica como está). `@[Nome]` vira menção do mesmo jeito, por
 * `resolvePerson`. Imagem e arquivo do Tramaki (`/api/attachments/<id>`) voltam a ser os nós deles; imagem
 * de outro site vira um link. HTML não é interpretado: fica como texto.
 * Lança erro se o resultado não couber no schema do editor.
 */
export function fromMarkdown(
  markdown: string,
  resolvePage: Resolve = () => null,
  resolvePerson: Resolve = () => null,
): JSONContent {
  manager ??= new MarkdownManager({ extensions: [...editorExtensions, MarkdownImage] });
  const parsed = manager.parse(markdown) as JSONContent;
  const doc = normalize(parsed, { resolvePage, resolvePerson });
  doc.content = (doc.content ?? []).map(integrationLink);
  if (!doc.content?.length) doc.content = [{ type: 'paragraph' }];
  return parseDocument(doc);
}

/** Id do que tem este título ou nome, ou null. */
type Resolve = (name: string) => string | null;

function normalize(
  node: JSONContent,
  resolvers: { resolvePage: Resolve; resolvePerson: Resolve },
): JSONContent {
  // Código é literal: o schema nem aceita link ou menção dentro dele.
  if (node.type === 'codeBlock') return node;
  let content = (node.content ?? []).flatMap((child) =>
    child.type === 'text'
      ? replaceInText(child, PAGE_LINK_TEXT, (label) => {
          const pageId = resolvers.resolvePage(label);
          return pageId ? { type: 'pageLink', attrs: { pageId, label } } : null;
        }).flatMap((part) =>
          replaceInText(part, MENTION, (label) => {
            const userId = resolvers.resolvePerson(label);
            return userId ? { type: 'mention', attrs: { userId, label } } : null;
          }),
        )
      : [normalize(child, resolvers)],
  );
  if (BLOCK_CONTAINERS.has(node.type ?? '')) content = wrapInline(content).flatMap(withAttachments);
  // O item de lista precisa começar por um parágrafo.
  if (LIST_ITEMS.has(node.type ?? '') && content[0]?.type !== 'paragraph')
    content = [{ type: 'paragraph' }, ...content];
  // Célula vazia (`|  |`) perde o parágrafo vazio acima, mas o schema exige um bloco nela.
  if (TABLE_CELLS.has(node.type ?? '') && !content.length) content = [{ type: 'paragraph' }];
  return { ...node, content };
}

/**
 * Parágrafo ou título com imagens: cada uma vira um bloco, e o texto em volta continua no lugar. Parágrafo com
 * só um link para um anexo vira o cartão do arquivo.
 */
function withAttachments(node: JSONContent): JSONContent[] {
  if (node.type !== 'paragraph' && node.type !== 'heading') return [node];
  const children = node.content ?? [];
  const only = children.length === 1 ? children[0] : null;
  const href = only?.marks?.length === 1 ? only.marks[0]!.attrs?.['href'] : null;
  const file = typeof href === 'string' ? attachmentIdOf(href) : null;
  if (file && node.type === 'paragraph')
    return [{ type: 'attachment', attrs: { attachmentId: file, name: only!.text ?? '' } }];
  if (!children.some((child) => child.type === 'markdownImage')) return [node];

  const result: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    const content = trimEdges(run);
    if (content.length) result.push({ ...node, content });
    run = [];
  };
  for (const child of children) {
    if (child.type !== 'markdownImage') {
      run.push(child);
      continue;
    }
    const { href: src, alt } = child.attrs as { href: string; alt: string };
    const attachmentId = attachmentIdOf(src);
    if (attachmentId) {
      flush();
      result.push({ type: 'image', attrs: { attachmentId, alt } });
    } else
      run.push({
        type: 'text',
        text: alt || src || 'imagem',
        ...(/^https?:\/\//i.test(src) && { marks: [{ type: 'link', attrs: { href: src } }] }),
      });
  }
  flush();
  return result;
}

/** Tira o espaço que separava o texto da imagem, no começo e no fim do parágrafo. */
function trimEdges(content: JSONContent[]): JSONContent[] {
  const last = content.length - 1;
  return content
    .map((child, index) => {
      if (child.type !== 'text') return child;
      let text = child.text ?? '';
      if (index === 0) text = text.trimStart();
      if (index === last) text = text.trimEnd();
      return { ...child, text };
    })
    .filter((child) => child.type !== 'text' || child.text);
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
