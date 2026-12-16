import { createHash } from 'node:crypto';
import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { BlameView, ProductionView, PublishedPage } from '@tramaki/shared';
import type { Request, Response } from 'express';
import { RevisionsService } from '../revisions/revisions.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { PromotionsService } from './promotions.service.js';

/**
 * Leitura da Produção (a versão oficial). Ela só muda por aprovação, então o cliente revalida com ETag
 * e recebe 304 quando nada mudou (barato para a PWA e para os agentes).
 */
@Controller('workspaces/:workspaceId')
export class ProductionController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly promotions: PromotionsService,
    private readonly revisions: RevisionsService,
  ) {}

  @Get('production')
  async pages(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<PublishedPage[]> {
    const { hiddenSpaces } = await this.access.scope(
      session.user.id,
      workspaceId,
      'production:read',
    );
    return (await this.promotions.publishedPages(workspaceId)).filter(
      (page) => !hiddenSpaces.has(page.spaceId),
    );
  }

  /** Quem mexeu por último em cada trecho da versão oficial (ADR 0029); null = ainda não publicada. */
  @Get('pages/:pageId/production/blame')
  async blame(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ blame: BlameView | null }> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'production:read');
    const published = await this.promotions.production(workspaceId, pageId);
    return {
      blame: published && (await this.revisions.blame(workspaceId, pageId, published.id)),
    };
  }

  @Get('pages/:pageId/production')
  async page(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ProductionView | undefined> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'production:read');
    const view = await this.promotions.published(workspaceId, pageId);
    // Muda quando outra revisão é publicada ou quando a página é renomeada.
    const version = JSON.stringify([view.revision?.id ?? null, view.page.title, view.page.slug]);
    const etag = `"${createHash('sha256').update(version).digest('base64url').slice(0, 22)}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'private, no-cache');
    if (request.headers['if-none-match'] === etag) {
      response.status(304);
      return undefined;
    }
    return view;
  }
}
