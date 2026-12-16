import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNotNull, isNull, schema, type Db } from '@tramaki/db';
import {
  buildPageTree,
  type IndexPage,
  type PageNode,
  type TreeNode,
  type WorkspaceIndex,
} from '@tramaki/shared';
import {
  outlineOf,
  pageTitleResolver,
  withPageLinkLabels,
  withTitleLinks,
} from '@tramaki/shared/editor';
import { DB } from '../db/db.token.js';
import { WikiService } from '../pages/wiki.service.js';

const { workspace, revision, collabSession, pageLink, productionHead, page } = schema;

/**
 * Índice global do workspace (issue #40). Para cada página usa o Staging atual: o rascunho da sessão
 * mais recente, se for mais novo que a última revisão; senão, a revisão. Ligações vêm de `page_link`
 * e dos `[[Título]]` em texto que hoje têm página (criada depois de salvar).
 */
@Injectable()
export class WorkspaceIndexService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
  ) {}

  /** `hiddenSpaces`: spaces restritos que a pessoa não vê (ADR 0025); somem do mapa e dos totais. */
  async build(
    workspaceId: string,
    hiddenSpaces: ReadonlySet<string> = new Set(),
  ): Promise<WorkspaceIndex> {
    const [ws] = await this.db
      .select({ id: workspace.id, name: workspace.name, slug: workspace.slug })
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .limit(1);
    if (!ws) throw new NotFoundException('Workspace não encontrado');

    const [allSpaces, allPages, revisions, drafts, links, allPublished] = await Promise.all([
      this.wiki.listSpaces(workspaceId),
      this.wiki.listAllPages(workspaceId),
      // Última revisão de cada página.
      this.db
        .selectDistinctOn([revision.pageId], {
          pageId: revision.pageId,
          content: revision.contentJson,
          at: revision.createdAt,
        })
        .from(revision)
        .where(eq(revision.workspaceId, workspaceId))
        .orderBy(revision.pageId, desc(revision.number)),
      // Último rascunho gravado de cada página.
      this.db
        .selectDistinctOn([collabSession.pageId], {
          pageId: collabSession.pageId,
          content: collabSession.contentJson,
          at: collabSession.updatedAt,
        })
        .from(collabSession)
        .where(
          and(eq(collabSession.workspaceId, workspaceId), isNotNull(collabSession.contentJson)),
        )
        .orderBy(collabSession.pageId, desc(collabSession.createdAt)),
      this.db
        .select({ source: pageLink.sourcePageId, target: pageLink.targetPageId })
        .from(pageLink)
        .where(eq(pageLink.workspaceId, workspaceId)),
      this.db
        .select({
          pageId: productionHead.pageId,
          revisionNumber: revision.number,
          publishedAt: productionHead.updatedAt,
        })
        .from(productionHead)
        .innerJoin(revision, eq(revision.id, productionHead.revisionId))
        .innerJoin(page, eq(page.id, productionHead.pageId))
        .where(and(eq(productionHead.workspaceId, workspaceId), isNull(page.deletedAt))),
    ]);

    const spaces = allSpaces.filter((s) => !hiddenSpaces.has(s.id));
    const pages = allPages.filter((p) => !hiddenSpaces.has(p.spaceId));
    const alive = new Set(pages.map((p) => p.id));
    const published = allPublished.filter((row) => alive.has(row.pageId));
    const latestRevision = new Map(revisions.map((row) => [row.pageId, row]));
    const latestDraft = new Map(drafts.map((row) => [row.pageId, row]));
    const productionOf = new Map(published.map((row) => [row.pageId, row]));
    const linksTo = new Map<string, Set<string>>();
    const linkedFrom = new Map<string, Set<string>>();
    const connect = (source: string, target: string) => {
      // Ligação com página excluída (de qualquer lado) não aparece no mapa.
      if (source === target || !alive.has(source) || !alive.has(target)) return;
      linksTo.set(source, (linksTo.get(source) ?? new Set()).add(target));
      linkedFrom.set(target, (linkedFrom.get(target) ?? new Set()).add(source));
    };
    for (const { source, target } of links) connect(source, target);
    // Só as páginas visíveis entram na busca por título: um título escondido nunca é revelado.
    const resolveTitle = pageTitleResolver(pages);
    const currentOf = new Map(
      pages.flatMap((node) => {
        const head = latestRevision.get(node.id);
        const draft = latestDraft.get(node.id);
        const current = draft && (!head || draft.at >= head.at) ? draft : head;
        if (!current) return [];
        const titleLinks = new Set<string>();
        const content = withTitleLinks(
          current.content as Parameters<typeof outlineOf>[0],
          (title) => {
            const target = resolveTitle(title, node.spaceId);
            if (target) titleLinks.add(target);
            return target;
          },
        );
        for (const target of titleLinks) connect(node.id, target);
        return [[node.id, { content, at: current.at }] as const];
      }),
    );
    const spaceNames = new Map(spaces.map((s) => [s.id, s.name]));
    const byId = new Map(pages.map((p) => [p.id, p]));
    const titles = new Map(pages.map((p) => [p.id, p.title]));
    const pathOf = (node: PageNode): string => {
      const names = [node.title];
      for (let parent = node.parentId && byId.get(node.parentId); parent;) {
        names.unshift(parent.title);
        parent = parent.parentId ? byId.get(parent.parentId) : undefined;
      }
      return [spaceNames.get(node.spaceId) ?? '', ...names].join(' / ');
    };

    const toIndexPage = (node: PageNode): IndexPage => {
      const current = currentOf.get(node.id);
      // Rótulos dos links com o título atual (o rascunho guarda o título do momento em que citou).
      const outline = current
        ? outlineOf(withPageLinkLabels(current.content, titles))
        : { summary: '', headings: [] };
      const production = productionOf.get(node.id);
      return {
        ...node,
        path: pathOf(node),
        ...outline,
        linksTo: [...(linksTo.get(node.id) ?? [])],
        linkedFrom: [...(linkedFrom.get(node.id) ?? [])],
        production: production
          ? {
              revisionNumber: production.revisionNumber,
              publishedAt: production.publishedAt.toISOString(),
            }
          : null,
        updatedAt: current?.at.toISOString() ?? null,
      };
    };

    const indexSpaces = spaces.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      description: s.description,
      // Ordem de árvore (pai antes dos filhos), para o Markdown aninhar sem montar a árvore de novo.
      pages: flatten(buildPageTree(pages.filter((p) => p.spaceId === s.id).map(toIndexPage))),
    }));
    return {
      workspace: ws,
      generatedAt: new Date().toISOString(),
      totals: {
        spaces: spaces.length,
        pages: pages.length,
        links: [...linksTo.values()].reduce((total, targets) => total + targets.size, 0),
        published: published.length,
      },
      spaces: indexSpaces,
    };
  }
}

function flatten(nodes: TreeNode<IndexPage>[]): IndexPage[] {
  return nodes.flatMap(({ children, ...node }) => [node, ...flatten(children)]);
}
