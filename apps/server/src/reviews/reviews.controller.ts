import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { pageReviewSchema, type PageReview } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { ReviewsService } from './reviews.service.js';

/** Responsável e prazo de revisão (ADR 0039): quem vê o rascunho lê; quem edita define. */
@Controller('workspaces/:workspaceId')
export class ReviewsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly reviews: ReviewsService,
  ) {}

  /** Ids das páginas com a revisão vencida, para a árvore de páginas. */
  @Get('reviews/overdue')
  async overdue(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<string[]> {
    const { hiddenPages } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    return (await this.reviews.overdue(workspaceId)).filter((id) => !hiddenPages.has(id));
  }

  @Get('pages/:pageId/review')
  async get(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ review: PageReview | null }> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    return { review: await this.reviews.get(workspaceId, pageId) };
  }

  @Put('pages/:pageId/review')
  async set(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() raw: unknown,
  ): Promise<{ review: PageReview | null }> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:write');
    const input = parseBody(pageReviewSchema, raw);
    return { review: await this.reviews.set(workspaceId, pageId, input, session.user) };
  }

  @Post('pages/:pageId/review/done')
  async done(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ review: PageReview | null }> {
    const role = await this.access.requirePage(
      session.user.id,
      workspaceId,
      pageId,
      'staging:read',
    );
    return { review: await this.reviews.done(workspaceId, pageId, session.user, role) };
  }
}
