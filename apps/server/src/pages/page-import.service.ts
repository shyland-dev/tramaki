import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, schema, type Db } from '@tramaki/db';
import {
  importTitle,
  slugOr,
  stripTitleHeading,
  type PageImport,
  type PageNode,
} from '@tramaki/shared';
import { fromMarkdown } from '@tramaki/shared/editor/from-markdown';
import type { Actor } from '../audit/audit.js';
import { AuditService } from '../audit/audit.service.js';
import { DB } from '../db/db.token.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { WikiService } from './wiki.service.js';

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

    const taken = new Set(
      (
        await this.db
          .select({ slug: schema.page.slug })
          .from(schema.page)
          .where(and(eq(schema.page.spaceId, spaceId), isNull(schema.page.deletedAt)))
      ).map((row) => row.slug),
    );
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
