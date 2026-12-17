import type { JSONContent } from '@tiptap/core';
import { attachmentUrl } from '../attachment.ts';
import { mentionMarkdown } from './mention.ts';

/**
 * Converte o documento do editor (JSON do ProseMirror) em Markdown (CommonMark com ~~riscado~~).
 * Cobre os nós e marks de `editorExtensions`; é a base do diff da promoção (ADR 0005) e da leitura por agentes.
 */
export function toMarkdown(doc: JSONContent): string {
  return blocks(doc.content ?? [], '\n\n').trim() + '\n';
}

function blocks(nodes: JSONContent[], separator: string): string {
  return nodes
    .map(block)
    .filter((text) => text !== null)
    .join(separator);
}

function block(node: JSONContent): string | null {
  switch (node.type) {
    case 'paragraph':
      return inline(node.content ?? []);
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.['level'] ?? 1), 1), 6);
      return `${'#'.repeat(level)} ${inline(node.content ?? [])}`;
    }
    case 'bulletList':
      return (node.content ?? []).map((item) => listItem(item, '- ')).join('\n');
    case 'taskList':
      return (node.content ?? [])
        .map((item) => listItem(item, item.attrs?.['checked'] ? '- [x] ' : '- [ ] ', 2))
        .join('\n');
    case 'orderedList': {
      const start = Number(node.attrs?.['start'] ?? 1);
      return (node.content ?? [])
        .map((item, index) => listItem(item, `${start + index}. `))
        .join('\n');
    }
    case 'blockquote':
      return prefixLines(blocks(node.content ?? [], '\n\n'), '> ', '>');
    case 'codeBlock': {
      const code = (node.content ?? []).map((child) => child.text ?? '').join('');
      const fence = code.includes('```') ? '~~~~' : '```';
      const language = String(node.attrs?.['language'] ?? '');
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case 'horizontalRule':
      return '---';
    case 'integrationLink':
      // Link vivo (ADR 0019): no Markdown é a URL pura, sozinha no parágrafo.
      return String(node.attrs?.['url'] ?? '') || null;
    case 'image':
      return `![${linkText(node.attrs?.['alt'])}](${attachmentUrl(String(node.attrs?.['attachmentId']))})`;
    case 'attachment':
      return `[${linkText(node.attrs?.['name'] || 'arquivo')}](${attachmentUrl(String(node.attrs?.['attachmentId']))})`;
    case 'table':
      return table(node);
    default:
      return null;
  }
}

/**
 * Tabela GFM. A primeira linha vira o cabeçalho (GFM exige um). Quebras dentro da célula viram
 * `<br>` e `|` é escapado, para a célula continuar numa linha só.
 */
function table(node: JSONContent): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) =>
      blocks(cell.content ?? [], '\n')
        .replace(/\|/g, '\\|')
        // Quebra de linha forçada (`\` + fim de linha) e parágrafos viram <br>.
        .replace(/\\?\n+/g, '<br>'),
    ),
  );
  const columns = Math.max(1, ...rows.map((cells) => cells.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: columns }, (_, index) => cells[index] ?? '').join(' | ')} |`;
  const [header = [], ...body] = rows;
  return [line(header), line(Array<string>(columns).fill('---')), ...body.map(line)].join('\n');
}

/** `width`: recuo das linhas de baixo. Na tarefa é o do `- `, porque o `[ ]` já é conteúdo do item. */
function listItem(item: JSONContent, marker: string, width = marker.length): string {
  const body = blocks(item.content ?? [], '\n');
  const indent = ' '.repeat(width);
  return prefixLines(body, indent, '').replace(indent, marker);
}

function prefixLines(text: string, prefix: string, emptyPrefix: string): string {
  return text
    .split('\n')
    .map((line) => (line === '' ? emptyPrefix : prefix + line))
    .join('\n');
}

function inline(nodes: JSONContent[]): string {
  return nodes
    .map((node, index) => {
      if (node.type === 'hardBreak') return '\\\n';
      if (node.type === 'pageLink') return pageLink(node);
      if (node.type === 'mention') return mentionMarkdown(String(node.attrs?.['label'] ?? ''));
      if (node.type !== 'text' || !node.text) return '';
      const text = applyMarks(node);
      // `@[Nome](...)` viraria um link: o parêntese logo depois da menção é escapado.
      return nodes[index - 1]?.type === 'mention' && text.startsWith('(') ? `\\${text}` : text;
    })
    .join('');
}

// `[[Título]]`, como no Obsidian. `]` e `|` no título quebrariam a sintaxe, então são escapados.
function pageLink(node: JSONContent): string {
  const label = String(node.attrs?.['label'] || 'Página').replace(/[\\\]|]/g, '\\$&');
  return `[[${label}]]`;
}

/** Texto dentro de `[...]`: numa linha só e escapado. */
const linkText = (value: unknown): string =>
  escapeText(
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  );

function applyMarks(node: JSONContent): string {
  const marks = node.marks ?? [];
  const has = (type: string) => marks.some((mark) => mark.type === type);
  let text = has('code') ? codeSpan(node.text!) : escapeText(node.text!);
  if (has('bold')) text = `**${text}**`;
  if (has('italic')) text = `*${text}*`;
  if (has('strike')) text = `~~${text}~~`;
  const link = marks.find((mark) => mark.type === 'link');
  if (link)
    text = `[${text}](${String(link.attrs?.['href'] ?? '').replace(/[()\s]/g, encodeURIComponent)})`;
  return text;
}

function codeSpan(text: string): string {
  const fence = text.includes('`') ? '``' : '`';
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

// Escapa o que mudaria o sentido em Markdown: marcadores inline e o início de linha de bloco.
function escapeText(text: string): string {
  return text.replace(/[\\`*_~[\]<]/g, '\\$&').replace(/^(#{1,6}\s|>|[-+]\s|\d+[.)]\s)/, '\\$1');
}
