import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { attachmentUrl, stripTitleHeading } from '@tramaki/shared';
import { readZip, type ZipEntry } from './zip.js';

/** Página do export, em ordem: o pai (índice em `pages`) sempre vem antes dos filhos. */
export interface NotionPage {
  title: string;
  parent: number | null;
  /**
   * Markdown com os links internos como `[[notion:N]]` (N = índice da página de destino) e as imagens e
   * anexos já com o endereço que terão (`assets`).
   */
  markdown: string;
}

/** Imagem ou anexo citado numa página. */
export interface NotionAsset {
  /** Id do anexo que o import deve criar: os links do Markdown já apontam para ele. */
  id: string;
  name: string;
  /** Índice da primeira página que o cita. */
  page: number;
  image: boolean;
  read: ZipEntry['read'];
}

export interface NotionExport {
  pages: NotionPage[];
  assets: NotionAsset[];
  /** Imagens e anexos citados que não vieram no zip. */
  images: number;
  files: number;
}

export class NotionImportError extends Error {}

export const MAX_NOTION_PAGES = 2000;
/** Texto (Markdown e CSV) do export inteiro, já descompactado. */
export const MAX_NOTION_TEXT_BYTES = 20 * 1024 * 1024;

/** Link interno no Markdown convertido; o import troca pelo id da página criada. */
export const NOTION_LINK = /^notion:(\d+)$/;
const token = (index: number) => `[[notion:${index}]]`;

// O Notion termina nomes de arquivo e pastas com o id da página (32 hex), e URLs também.
const FILE_ID = / ([0-9a-f]{32})$/i;
const URL_ID = /([0-9a-f]{32})(?:[?#].*)?$/i;
const MARKDOWN_LINK = /(!?)\[([^\]]*)\]\(([^)\s]+)\)/g;

interface Node {
  key: string;
  kind: 'md' | 'csv';
  text: string;
}

/**
 * Converte o export do Notion ("Markdown & CSV") em páginas do Tramaki (ADR 0022). A página
 * `Pai <id>.md` tem as filhas na pasta `Pai <id>/`. Um banco de dados é `Banco <id>.csv` (ou
 * `_all.csv`) com uma página por linha na pasta de mesmo nome: vira uma página com a tabela.
 */
export function parseNotionExport(zip: Buffer): NotionExport {
  const files = new Map<string, ZipEntry>();
  const nodes = collectNodes(readZip(zip), files);
  if (!nodes.length)
    throw new NotionImportError(
      'Nenhuma página encontrada. Exporte do Notion em "Markdown & CSV" e envie o .zip.',
    );
  if (nodes.length > MAX_NOTION_PAGES)
    throw new NotionImportError(
      `O export tem ${nodes.length} páginas; o limite é ${MAX_NOTION_PAGES} por vez. Exporte em partes.`,
    );

  const indexByKey = new Map(nodes.map((node, index) => [node.key, index]));
  const indexById = new Map<string, number>();
  nodes.forEach((node, index) => {
    const id = FILE_ID.exec(posix.basename(node.key))?.[1];
    if (id) indexById.set(id.toLowerCase(), index);
  });

  const titles = nodes.map(titleOf);
  const parents = nodes.map((node) => parentOf(node.key, indexByKey));
  const result: NotionExport = { pages: [], assets: [], images: 0, files: 0 };
  const assets = new Map<string, NotionAsset>();

  const resolve = (target: string, fromDir: string): number | null => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      if (!/^https?:\/\/([\w-]+\.)*notion\.(so|site)\//i.test(target)) return null;
      const id = URL_ID.exec(target)?.[1];
      return id ? (indexById.get(id.toLowerCase()) ?? null) : null;
    }
    const path = posix.normalize(posix.join(fromDir, safeDecode(target.split('#')[0]!)));
    const key = path.replace(/(_all)?\.csv$|\.md$/i, '');
    const byKey = indexByKey.get(key);
    if (byKey !== undefined) return byKey;
    const id = FILE_ID.exec(posix.basename(key))?.[1];
    return id ? (indexById.get(id.toLowerCase()) ?? null) : null;
  };

  /** O arquivo citado, se veio no zip. */
  const assetAt = (target: string, fromDir: string, page: number, image: boolean) => {
    const path = posix.normalize(posix.join(fromDir, safeDecode(target)));
    const entry = files.get(path);
    if (!entry) return null;
    let asset = assets.get(path);
    if (!asset) {
      const name = posix.basename(path);
      asset = { id: randomUUID(), name, page, image, read: entry.read };
      assets.set(path, asset);
      result.assets.push(asset);
    }
    return asset;
  };

  const convertLinks = (markdown: string, fromDir: string, page: number): string =>
    markdown.replace(MARKDOWN_LINK, (match, bang: string, text: string, target: string) => {
      const external = /^[a-z][a-z0-9+.-]*:/i.test(target);
      if (bang) {
        if (external) return `[${text || 'imagem'}](${target})`;
        const asset = assetAt(target, fromDir, page, true);
        if (asset) return `![${text === asset.name ? '' : text}](${attachmentUrl(asset.id)})`;
        result.images++;
        return missingImage(posix.basename(safeDecode(target)));
      }
      const index = resolve(target, fromDir);
      if (index !== null) return token(index);
      if (external) return match;
      const asset = assetAt(target, fromDir, page, false);
      if (asset) return `[${text || asset.name}](${attachmentUrl(asset.id)})`;
      result.files++;
      return missingFile(posix.basename(safeDecode(target)));
    });

  nodes.forEach((node, index) => {
    const fromDir = posix.dirname(node.key);
    const markdown =
      node.kind === 'csv'
        ? csvTable(node.text, index, parents, titles, (cell) => convertLinks(cell, fromDir, index))
        : convertLinks(asides(stripTitleHeading(node.text, titles[index]!)), fromDir, index);
    result.pages.push({ title: titles[index]!, parent: parents[index]!, markdown });
  });
  return result;
}

const missingImage = (name: string) => `[imagem: ${name}]`;
const missingFile = (name: string) => `[arquivo: ${name}]`;

/** Troca os links de um anexo que não deu para guardar pelo nome dele. */
export function withoutAsset(markdown: string, asset: NotionAsset): string {
  return markdown.replace(MARKDOWN_LINK, (match, bang: string, _text: string, target: string) =>
    target === attachmentUrl(asset.id) ? (bang ? missingImage : missingFile)(asset.name) : match,
  );
}

/**
 * Arquivos .md e .csv do export (inclusive dentro de zips em partes), pais antes dos filhos. Os outros vão
 * para `files`, sem descompactar.
 */
function collectNodes(entries: ZipEntry[], files: Map<string, ZipEntry>): Node[] {
  const nodes = new Map<string, Node>();
  let total = 0;
  const visit = (list: ZipEntry[], level: number) => {
    for (const entry of list) {
      const path = posix.normalize(entry.path.replace(/\\/g, '/')).replace(/^(\.\/)+/, '');
      if (path.startsWith('__MACOSX/') || path.startsWith('../')) continue;
      if (/\.zip$/i.test(path)) {
        if (level < 2) visit(readZip(entry.read()), level + 1);
        continue;
      }
      const csv = /\.csv$/i.test(path);
      if (!csv && !/\.md$/i.test(path)) {
        files.set(path, entry);
        continue;
      }
      const all = /_all\.csv$/i.test(path);
      const key = path.replace(/(_all)?\.csv$|\.md$/i, '');
      // O `_all.csv` tem todas as linhas (o outro só a visão padrão): ele vence.
      if (csv && nodes.get(key)?.kind === 'csv' && !all) continue;
      const data = entry.read();
      total += data.length;
      if (total > MAX_NOTION_TEXT_BYTES)
        throw new NotionImportError('O texto do export passa de 20 MB. Exporte em partes.');
      nodes.set(key, {
        key,
        kind: csv ? 'csv' : 'md',
        text: data.toString('utf8').replace(/^\uFEFF/, ''),
      });
    }
  };
  visit(entries, 0);
  return [...nodes.values()].sort(
    (a, b) => depthOf(a.key) - depthOf(b.key) || a.key.localeCompare(b.key),
  );
}

const depthOf = (key: string) => key.split('/').length;

/** A página da pasta mais próxima acima (`Pai <id>/Filha.md` → `Pai <id>`), ou a raiz. */
function parentOf(key: string, indexByKey: Map<string, number>): number | null {
  for (let dir = posix.dirname(key); dir !== '.' && dir !== '/'; dir = posix.dirname(dir)) {
    const index = indexByKey.get(dir);
    if (index !== undefined) return index;
  }
  return null;
}

function titleOf(node: Node): string {
  const fromHeading =
    node.kind === 'md' ? /^\s*#\s+(.+?)\s*#*\s*(?:\r?\n|$)/.exec(node.text)?.[1] : null;
  const fromName = posix.basename(node.key).replace(FILE_ID, '').trim();
  return (fromHeading || fromName || 'Sem título').slice(0, 160);
}

/** Callouts do Notion (`<aside>`) viram citação; HTML não é interpretado pelo editor. */
function asides(markdown: string): string {
  return markdown.replace(/<aside>\s*([\s\S]*?)\s*<\/aside>/g, (_, body: string) =>
    body
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n'),
  );
}

/** Banco de dados: tabela com as propriedades; a primeira coluna liga para a página da linha. */
function csvTable(
  text: string,
  index: number,
  parents: (number | null)[],
  titles: string[],
  convertLinks: (cell: string) => string,
): string {
  const [header, ...rows] = parseCsv(text);
  if (!header?.length) return '';
  const rowPages = new Map<string, number>();
  parents.forEach((parent, child) => {
    if (parent === index) rowPages.set(titles[child]!.trim().toLowerCase(), child);
  });
  const cell = (value: string) =>
    convertLinks(value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()) || ' ';
  const lines = [
    `| ${header.map(cell).join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => {
      const cells = header.map((_, column) => cell(row[column] ?? ''));
      const page = rowPages.get((row[0] ?? '').trim().toLowerCase());
      if (page !== undefined) cells[0] = token(page);
      return `| ${cells.join(' | ')} |`;
    }),
  ];
  return lines.join('\n');
}

/** CSV (RFC 4180): aspas, aspas dobradas e quebras de linha dentro de aspas. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
