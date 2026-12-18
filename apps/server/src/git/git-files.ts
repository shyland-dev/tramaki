import { posix } from 'node:path';
import type { GitLayout } from '@tramaki/shared';
import { DEFAULT_BRAND_NAME, attachmentUrl, stripTitleHeading } from '@tramaki/shared';
import {
  collectAttachments,
  pageTitleResolver,
  toMarkdown,
  withPageLinkLabels,
  withTitleLinks,
} from '@tramaki/shared/editor';

type Doc = Parameters<typeof toMarkdown>[0];

/** Página publicada, como vai para o repositório. */
export interface PublishedDoc {
  id: string;
  parentId: string | null;
  spaceId: string;
  spaceSlug: string;
  title: string;
  slug: string;
  content: Doc;
  number: number;
  requestedBy: string;
  approvedBy: string | null;
}

/** Imagem ou anexo de uma página, sem o conteúdo. */
export interface PublishedFile {
  id: string;
  name: string;
  size: number;
  blobSha: string;
}

/**
 * Marca no fim de cada arquivo, invisível no Markdown: diz que ele é do Tramaki. Sem ela (e sem
 * registro de envio), um arquivo do repositório nunca é alterado nem apagado.
 */
const marker = (pageId: string) => `<!-- tramaki:${pageId} -->`;
export const isOurs = (content: string) => /<!-- tramaki:[\w-]+ -->\s*$/.test(content);

/**
 * Caminho de cada página. `bySpace` põe cada space num diretório. Página-mãe que não está na lista
 * (não publicada) é pulada: o nome de um rascunho não aparece no repositório.
 */
export function gitPaths(
  pages: readonly PublishedDoc[],
  options: { directory: string; layout: GitLayout; bySpace: boolean },
  parents: ReadonlyMap<string, string | null>,
): Map<string, string> {
  const published = new Map(pages.map((page) => [page.id, page]));
  const trail = (page: PublishedDoc): string[] => {
    const slugs: string[] = [];
    const seen = new Set([page.id]);
    for (let id = page.parentId; id && !seen.has(id); id = parents.get(id) ?? null) {
      seen.add(id);
      const parent = published.get(id);
      if (parent) slugs.unshift(parent.slug);
    }
    return slugs;
  };
  return new Map(
    pages.map((page) => {
      const parts = [
        options.directory,
        options.bySpace ? page.spaceSlug : '',
        ...trail(page),
        options.layout === 'directories' ? `${page.slug}/README.md` : `${page.slug}.md`,
      ];
      return [page.id, parts.filter(Boolean).join('/')];
    }),
  );
}

/**
 * Caminho de cada imagem e anexo citado: no diretório da primeira página que o cita, com o nome original
 * (`logo.png`, ou `logo-2.png` se já houver outro). `allowed` são os que podem ir.
 */
export function gitFilePaths(
  pages: readonly PublishedDoc[],
  paths: ReadonlyMap<string, string>,
  allowed: ReadonlyMap<string, PublishedFile>,
): Map<string, { page: PublishedDoc; file: PublishedFile }> {
  // Arquivo não pode ter o nome de outro arquivo nem de um diretório (sem diferenciar maiúsculas).
  const used = new Set<string>();
  for (const path of paths.values()) {
    const parts = path.toLowerCase().split('/');
    parts.forEach((_, index) => used.add(parts.slice(0, index + 1).join('/')));
  }
  const placed = new Set<string>();
  const result = new Map<string, { page: PublishedDoc; file: PublishedFile }>();
  for (const page of pages) {
    const directory = paths.get(page.id)!.replace(/(?:\/README)?\.md$/, '');
    for (const id of collectAttachments(page.content).keys()) {
      const file = allowed.get(id);
      if (!file || placed.has(id)) continue;
      placed.add(id);
      const { name, ext } = posix.parse(file.name);
      let path = `${directory}/${file.name}`;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = `${directory}/${name}-${n}${ext}`;
      used.add(path.toLowerCase());
      result.set(path, { page, file });
    }
  }
  return result;
}

/** Markdown de cada página, com os links entre páginas e para os arquivos relativos a ela. */
export function gitFiles(
  pages: readonly PublishedDoc[],
  paths: ReadonlyMap<string, string>,
  files: ReadonlyMap<string, { file: PublishedFile }> = new Map(),
): Map<string, { page: PublishedDoc; content: string }> {
  const urls = new Map([...files].map(([path, { file }]) => [attachmentUrl(file.id), path]));
  const titles = new Map(pages.map((page) => [page.id, page.title]));
  const resolve = pageTitleResolver(pages);
  return new Map(
    pages.map((page) => {
      const path = paths.get(page.id)!;
      const linked = withPageLinkLabels(
        withTitleLinks(page.content, (title) => resolve(title, page.spaceId)),
        titles,
      );
      const directory = posix.dirname(path);
      const body = toMarkdown(plainNodes(linked, directory, paths)).replace(
        /\]\((\/api\/attachments\/[\w-]+)\)/g,
        (match, url: string) => {
          const target = urls.get(url);
          return target ? `](${linkPath(posix.relative(directory, target))})` : match;
        },
      );
      const title = toMarkdown({
        type: 'doc',
        content: [{ type: 'heading', attrs: { level: 1 }, content: [text(page.title)] }],
      });
      const markdown = stripTitleHeading(body, page.title).trim();
      const content = [title.trim(), markdown, marker(page.id)].filter(Boolean).join('\n\n') + '\n';
      return [path, { page, content }];
    }),
  );
}

/** Caminho dentro de `(...)`: espaços e parênteses quebrariam o link. */
const linkPath = (path: string) =>
  encodeURI(path).replace(/[()?#]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);

const text = (value: string, href?: string): Doc => ({
  type: 'text',
  text: value,
  ...(href && { marks: [{ type: 'link', attrs: { href } }] }),
});

/**
 * Troca o que só existe no Tramaki por Markdown comum: link de página vira link relativo (ou só o
 * título, se ela não está neste destino) e menção vira `@Nome`.
 */
function plainNodes(node: Doc, directory: string, paths: ReadonlyMap<string, string>): Doc {
  if (node.type === 'pageLink') {
    const label = String(node.attrs?.['label'] || 'Página');
    const target = paths.get(String(node.attrs?.['pageId']));
    return text(label, target && posix.relative(directory, target));
  }
  if (node.type === 'mention') return text(`@${String(node.attrs?.['label'] ?? '')}`);
  if (!node.content) return node;
  return { ...node, content: node.content.map((child) => plainNodes(child, directory, paths)) };
}

/**
 * Texto livre (títulos e nomes) dentro de mensagem de commit ou PR: sem quebra de linha, sem `@` que
 * notifique alguém e sem `#12` ou `#close`, que ligaria (ou fecharia) uma issue.
 */
const plain = (value: string) =>
  value
    .replace(/\s+/g, ' ')
    .replace(/@(?=\w)/g, '')
    .replace(/#(?=\d)/g, 'nº ')
    .replace(/#(?=\w)/g, '')
    .replace(/\bGH-(?=\d)/gi, 'GH ')
    .trim();

export interface GitMessage {
  title: string;
  body: string;
}

/** Até quantas páginas a mensagem lista uma a uma. */
const LISTED = 30;

/** Mensagem do commit e do PR: o que mudou, quem pediu e quem aprovou. */
export function gitMessage(
  changed: readonly PublishedDoc[],
  removed: number,
  brand = DEFAULT_BRAND_NAME,
): GitMessage {
  const credits = (page: PublishedDoc) =>
    `revisão ${page.number}, pedida por ${plain(page.requestedBy)}` +
    (page.approvedBy ? ` e aprovada por ${plain(page.approvedBy)}` : '');
  const count = (n: number, verb: string) => `${verb} ${n} ${n === 1 ? 'página' : 'páginas'}`;
  const [only] = changed;
  const title =
    only && changed.length === 1
      ? `docs: publica "${plain(only.title)}"`
      : `docs: ${changed.length ? count(changed.length, 'publica') : count(removed, 'remove')}`;
  const lines = changed.slice(0, LISTED).map((page) => `- ${plain(page.title)} (${credits(page)})`);
  if (changed.length > LISTED) lines.push(`- e mais ${changed.length - LISTED}`);
  if (removed && changed.length)
    lines.push(
      `- ${removed === 1 ? '1 arquivo saiu' : `${removed} arquivos saíram`} do lugar antigo`,
    );
  return { title, body: [...lines, '', `Enviado pelo ${brand}.`].join('\n').trim() };
}
