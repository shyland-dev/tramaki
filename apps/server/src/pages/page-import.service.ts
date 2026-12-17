import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, schema, type Db } from '@tramaki/db';
import {
  importTitle,
  MAX_ATTACHMENT_BYTES,
  slugOr,
  stripTitleHeading,
  type NotionImportResult,
  type PageImport,
  type PageNode,
} from '@tramaki/shared';
import { fromMarkdown } from '@tramaki/shared/editor/from-markdown';
import { AttachmentsService } from '../attachments/attachments.service.js';
import type { Actor } from '../audit/audit.js';
import { AuditService } from '../audit/audit.service.js';
import { DB } from '../db/db.token.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import {
  NOTION_LINK,
  NotionImportError,
  parseNotionExport,
  withoutAsset,
  type NotionExport,
} from './notion-export.js';
import { WikiService } from './wiki.service.js';
import { ZipError } from './zip.js';

/** Total de imagens e anexos de um export do Notion, já descompactados. */
const MAX_NOTION_ASSET_BYTES = 500 * 1024 * 1024;

/**
 * Importação de arquivos Markdown (issue #128). Cada arquivo vira uma página no Staging do space,
 * com o conteúdo numa revisão de origem `import`. Nada vai para a Produção.
 * `[[Título]]` vira link para a página do workspace com esse título, inclusive para as páginas
 * criadas no mesmo lote (por isso todas são criadas antes de o conteúdo ser convertido).
 */
@Injectable()
export class PageImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
    private readonly revisions: RevisionsService,
    private readonly audit: AuditService,
    private readonly attachments: AttachmentsService,
  ) {}

  async import(
    workspaceId: string,
    spaceId: string,
    userId: string,
    actor: Actor,
    input: PageImport,
  ): Promise<PageNode[]> {
    const parentId = input.parentId ?? null;
    const files = input.files.map((file) => {
      const title = importTitle(file.name);
      return { name: file.name, title, markdown: stripTitleHeading(file.markdown, title) };
    });

    // Valida tudo antes de criar qualquer página: um arquivo que o editor não aceita barra o lote.
    for (const file of files) {
      try {
        fromMarkdown(file.markdown);
      } catch {
        throw new BadRequestException(
          `O arquivo "${file.name}" tem uma estrutura que o editor não aceita.`,
        );
      }
    }

    const taken = await this.takenSlugs(spaceId);
    const parent = parentId ? await this.wiki.getPage(workspaceId, parentId) : null;

    const created: PageNode[] = [];
    for (const file of files) {
      const page = await this.wiki.createPage(workspaceId, spaceId, userId, {
        title: file.title,
        slug: freeSlug(slugOr(undefined, file.title), taken),
        parentId,
      });
      created.push(page);
      await this.audit.record({
        workspaceId,
        actor,
        action: 'page.created',
        target: { type: 'page', id: page.id, label: page.title },
        pageId: page.id,
        data: { spaceId, parentTitle: parent?.title ?? null },
      });
    }

    const pages = await this.db
      .select({ id: schema.page.id, title: schema.page.title })
      .from(schema.page)
      .where(and(eq(schema.page.workspaceId, workspaceId), isNull(schema.page.deletedAt)));
    const byTitle = new Map(pages.map((page) => [page.title.toLowerCase(), page.id]));
    // As páginas do lote vencem as antigas de mesmo título.
    for (const page of created) byTitle.set(page.title.toLowerCase(), page.id);

    for (const [index, file] of files.entries()) {
      await this.revisions.create({
        workspaceId,
        pageId: created[index]!.id,
        actor,
        origin: 'import',
        content: fromMarkdown(file.markdown, (title) => byTitle.get(title.toLowerCase()) ?? null),
        baseRevisionId: null,
      });
    }
    return created;
  }

  /**
   * Import do export do Notion (ADR 0022): cria a árvore de páginas no space (as do topo ficam em
   * `parentId`) e depois o conteúdo, com os links internos apontando para as páginas criadas.
   */
  async importNotion(
    workspaceId: string,
    spaceId: string,
    userId: string,
    actor: Actor,
    parentId: string | null,
    zip: Buffer,
  ): Promise<NotionImportResult> {
    let parsed: NotionExport;
    try {
      parsed = parseNotionExport(zip);
    } catch (error) {
      if (error instanceof NotionImportError || error instanceof ZipError)
        throw new BadRequestException(error.message);
      throw error;
    }

    const taken = await this.takenSlugs(spaceId);
    const parent = parentId ? await this.wiki.getPage(workspaceId, parentId) : null;
    const created: PageNode[] = [];
    for (const page of parsed.pages) {
      const above = page.parent === null ? null : created[page.parent]!;
      const node = await this.wiki.createPage(workspaceId, spaceId, userId, {
        title: page.title,
        slug: freeSlug(slugOr(undefined, page.title), taken),
        parentId: above?.id ?? parentId,
      });
      created.push(node);
      await this.audit.record({
        workspaceId,
        actor,
        action: 'page.created',
        target: { type: 'page', id: node.id, label: node.title },
        pageId: node.id,
        data: { spaceId, parentTitle: above?.title ?? parent?.title ?? null },
      });
    }

    const titles = new Map(created.map((page) => [page.id, page.title]));
    const resolve = (label: string) => {
      const match = NOTION_LINK.exec(label);
      return match ? (created[Number(match[1])]?.id ?? null) : null;
    };
    const { images, files, attached } = await this.storeAssets(
      workspaceId,
      userId,
      parsed,
      created,
    );
    let asText = 0;
    for (const [index, page] of parsed.pages.entries()) {
      let content: DocNode;
      try {
        content = withTitles(fromMarkdown(page.markdown, resolve), titles);
      } catch {
        content = plainText(page.markdown);
        asText++;
      }
      await this.revisions.create({
        workspaceId,
        pageId: created[index]!.id,
        actor,
        origin: 'import',
        content,
        baseRevisionId: null,
      });
    }
    return { pages: created.length, attached, images, files, asText };
  }

  /**
   * Guarda as imagens e os anexos do export. O que passa do limite (ou está corrompido) vira só o nome no
   * texto e entra na contagem do que ficou de fora.
   */
  private async storeAssets(
    workspaceId: string,
    userId: string,
    parsed: NotionExport,
    created: PageNode[],
  ): Promise<{ attached: number; images: number; files: number }> {
    let { images, files } = parsed;
    let attached = 0;
    let total = 0;
    for (const asset of parsed.assets) {
      let data: Buffer | null = null;
      try {
        if (total < MAX_NOTION_ASSET_BYTES) data = asset.read(MAX_ATTACHMENT_BYTES);
      } catch {
        // Grande demais ou corrompido: fica de fora.
      }
      if (data?.length) {
        total += data.length;
        attached++;
        await this.attachments.create({
          id: asset.id,
          workspaceId,
          pageId: created[asset.page]!.id,
          userId,
          name: asset.name,
          data,
        });
        continue;
      }
      if (asset.image) images++;
      else files++;
      for (const page of parsed.pages) page.markdown = withoutAsset(page.markdown, asset);
    }
    return { attached, images, files };
  }

  private async takenSlugs(spaceId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ slug: schema.page.slug })
      .from(schema.page)
      .where(and(eq(schema.page.spaceId, spaceId), isNull(schema.page.deletedAt)));
    return new Set(rows.map((row) => row.slug));
  }
}

/** Nó do documento do editor (o JSON do Tiptap). */
interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

/** Os links do Notion entram como `[[notion:N]]`: o texto do link vira o título da página. */
function withTitles(node: DocNode, titles: Map<string, string>): DocNode {
  if (node.type === 'pageLink') {
    const title = titles.get(String(node.attrs?.['pageId']));
    return title ? { ...node, attrs: { ...node.attrs, label: title } } : node;
  }
  return node.content
    ? { ...node, content: node.content.map((child) => withTitles(child, titles)) }
    : node;
}

/** Markdown que o editor não aceita entra como texto, um parágrafo por linha. */
function plainText(markdown: string): DocNode {
  const lines = markdown.split(/\r?\n/).filter((line) => line.trim());
  return {
    type: 'doc',
    content: lines.length
      ? lines.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
      : [{ type: 'paragraph' }],
  };
}

/** `slug`, ou `slug-2`, `slug-3`... o primeiro que ainda não existe no space (até 48 caracteres). */
function freeSlug(slug: string, taken: Set<string>): string {
  let candidate = slug;
  for (let n = 2; taken.has(candidate); n++) {
    const suffix = `-${n}`;
    candidate = `${slug.slice(0, 48 - suffix.length).replace(/-+$/, '')}${suffix}`;
  }
  taken.add(candidate);
  return candidate;
}
