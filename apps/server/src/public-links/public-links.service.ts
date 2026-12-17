import { randomBytes } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, schema, type Db } from '@tramaki/db';
import type { PagePublicLink, PublicLinks } from '@tramaki/shared';
import { recordAudit, type Actor } from '../audit/audit.js';
import { DB } from '../db/db.token.js';
import { WikiService } from '../pages/wiki.service.js';

const { page, revision, productionHead, publicLink, space, workspace } = schema;

/** Conteúdo publicado de uma página com link válido. */
export interface SharedRevision {
  workspaceId: string;
  pageId: string;
  title: string;
  content: Record<string, unknown>;
  publishedAt: Date;
}

/** Links públicos (ADR 0041). Quem chama confere a permissão, exceto em `open`, que é a regra do link. */
@Injectable()
export class PublicLinksService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wiki: WikiService,
  ) {}

  async settings(workspaceId: string): Promise<PublicLinks> {
    const [row] = await this.db
      .select({ enabled: workspace.publicLinks })
      .from(workspace)
      .where(eq(workspace.id, workspaceId));
    const links = await this.db
      .select({
        pageId: publicLink.pageId,
        title: page.title,
        createdBy: publicLink.createdBy,
        createdAt: publicLink.createdAt,
      })
      .from(publicLink)
      .innerJoin(page, eq(page.id, publicLink.pageId))
      .where(eq(publicLink.workspaceId, workspaceId))
      .orderBy(desc(publicLink.createdAt));
    return {
      enabled: row?.enabled ?? false,
      links: links.map((link) => ({ ...link, createdAt: link.createdAt.toISOString() })),
    };
  }

  async setEnabled(workspaceId: string, enabled: boolean, actor: Actor): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [changed] = await tx
        .update(workspace)
        .set({ publicLinks: enabled })
        .where(and(eq(workspace.id, workspaceId), eq(workspace.publicLinks, !enabled)))
        .returning({ name: workspace.name });
      if (!changed) return;
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'workspace.public_links_changed',
        target: { type: 'workspace', id: workspaceId, label: changed.name },
        data: { enabled },
      });
    });
  }

  async get(workspaceId: string, pageId: string): Promise<PagePublicLink> {
    await this.wiki.getPage(workspaceId, pageId);
    const [row] = await this.db
      .select({
        enabled: workspace.publicLinks,
        restricted: space.restricted,
        revisionId: productionHead.revisionId,
        token: publicLink.token,
        createdBy: publicLink.createdBy,
        createdAt: publicLink.createdAt,
      })
      .from(page)
      .innerJoin(workspace, eq(workspace.id, page.workspaceId))
      .innerJoin(space, eq(space.id, page.spaceId))
      .leftJoin(productionHead, eq(productionHead.pageId, page.id))
      .leftJoin(publicLink, eq(publicLink.pageId, page.id))
      .where(and(eq(page.workspaceId, workspaceId), eq(page.id, pageId)));
    return {
      available: !!row?.enabled && !row.restricted && !!row.revisionId,
      link: row?.token
        ? {
            token: row.token,
            createdBy: row.createdBy ?? '',
            createdAt: row.createdAt!.toISOString(),
          }
        : null,
    };
  }

  /** Cria o link, ou devolve o que já existe. */
  async create(workspaceId: string, pageId: string, actor: Actor): Promise<PagePublicLink> {
    const current = await this.get(workspaceId, pageId);
    if (!current.available)
      throw new ConflictException(
        'Só página publicada, em space aberto e com links públicos permitidos pelo admin.',
      );
    if (current.link) return current;
    const { title } = await this.wiki.getPage(workspaceId, pageId);
    await this.db.transaction(async (tx) => {
      const created = await tx
        .insert(publicLink)
        .values({
          pageId,
          workspaceId,
          token: randomBytes(24).toString('base64url'),
          createdBy: actor.name,
        })
        .onConflictDoNothing()
        .returning({ pageId: publicLink.pageId });
      if (!created.length) return;
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'page.link_created',
        target: { type: 'page', id: pageId, label: title },
        pageId,
      });
    });
    return this.get(workspaceId, pageId);
  }

  /** Vale também para página na lixeira: o admin revoga pela lista do workspace. */
  async revoke(workspaceId: string, pageId: string, actor: Actor): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(publicLink)
        .where(and(eq(publicLink.workspaceId, workspaceId), eq(publicLink.pageId, pageId)))
        .returning({ pageId: publicLink.pageId });
      if (!removed) return;
      const [row] = await tx.select({ title: page.title }).from(page).where(eq(page.id, pageId));
      await recordAudit(tx, {
        workspaceId,
        actor,
        action: 'page.link_revoked',
        target: { type: 'page', id: pageId, label: row?.title ?? '' },
        pageId,
      });
    });
  }

  /**
   * A versão publicada por trás do link, ou null. Tudo é conferido a cada abertura: a chave do workspace,
   * lixeira e space restrito.
   */
  async open(token: string): Promise<SharedRevision | null> {
    const [row] = await this.db
      .select({
        workspaceId: page.workspaceId,
        pageId: page.id,
        title: page.title,
        content: revision.contentJson,
        publishedAt: productionHead.updatedAt,
      })
      .from(publicLink)
      .innerJoin(
        workspace,
        and(eq(workspace.id, publicLink.workspaceId), eq(workspace.publicLinks, true)),
      )
      .innerJoin(page, and(eq(page.id, publicLink.pageId), isNull(page.deletedAt)))
      .innerJoin(
        space,
        and(eq(space.id, page.spaceId), isNull(space.deletedAt), eq(space.restricted, false)),
      )
      .innerJoin(productionHead, eq(productionHead.pageId, page.id))
      .innerJoin(revision, eq(revision.id, productionHead.revisionId))
      .where(eq(publicLink.token, token))
      .limit(1);
    return row ? { ...row, content: row.content as Record<string, unknown> } : null;
  }
}
