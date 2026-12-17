import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  can,
  promotionCreateSchema,
  promotionDecisionSchema,
  promotionListQuerySchema,
  type PromotionDetail,
  type PromotionError,
  type PromotionRequest,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import type { Permission } from '@tramaki/shared';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { PromotionsService } from './promotions.service.js';

// Pedidos de publicação (Staging → Produção). Quem lê o Staging vê os pedidos; quem edita pede; só
// reviewer/admin/owner aprova ou recusa (regra 1). Quem pediu pode cancelar o próprio pedido.
// Pedido de página num space restrito sem a pessoa (ADR 0025) não aparece e responde 404.
@Controller('workspaces/:workspaceId')
export class PromotionsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly promotions: PromotionsService,
  ) {}

  @Get('promotions')
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Query() raw: unknown,
  ): Promise<PromotionRequest[]> {
    const { hiddenPages } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    const list = await this.promotions.list(workspaceId, parseBody(promotionListQuerySchema, raw));
    return list.filter((request) => !hiddenPages.has(request.pageId));
  }

  @Get('promotions/:promotionId')
  async get(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('promotionId') promotionId: string,
  ): Promise<PromotionDetail> {
    await this.requirePromotion(session, workspaceId, promotionId, 'staging:read');
    const [detail, author] = await Promise.all([
      this.promotions.get(workspaceId, promotionId),
      this.promotions.authorOf(workspaceId, promotionId),
    ]);
    return { ...detail, own: author === session.user.id };
  }

  @Post('pages/:pageId/promotions')
  async request(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
  ): Promise<PromotionRequest> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'promotion:request');
    const input = parseBody(promotionCreateSchema, body ?? {});
    return this.promotions.request(workspaceId, pageId, userActor(session.user), input.message);
  }

  @Post('promotions/:promotionId/approve')
  @HttpCode(200)
  async approve(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('promotionId') promotionId: string,
    @Body() body: unknown,
  ): Promise<PromotionDetail> {
    await this.requirePromotion(session, workspaceId, promotionId, 'promotion:approve');
    const input = parseBody(promotionDecisionSchema, body ?? {});
    // Os admins podem exigir uma segunda pessoa (ADR 0031). Pedido do agente de IA conta como da dona.
    const grant = await this.access.grantOf(session.user.id, workspaceId);
    if (
      !grant?.permissions.includes('promotion:approve-own') &&
      (await this.promotions.authorOf(workspaceId, promotionId)) === session.user.id
    )
      throw new ForbiddenException({
        code: 'own_request',
        message: 'Neste workspace, outra pessoa precisa aprovar o seu pedido.',
      } satisfies PromotionError);
    return this.promotions.approve(
      workspaceId,
      promotionId,
      userActor(session.user),
      input.comment,
    );
  }

  @Post('promotions/:promotionId/reject')
  @HttpCode(200)
  async reject(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('promotionId') promotionId: string,
    @Body() body: unknown,
  ): Promise<PromotionDetail> {
    await this.requirePromotion(session, workspaceId, promotionId, 'promotion:approve');
    const input = parseBody(promotionDecisionSchema, body ?? {});
    return this.promotions.reject(workspaceId, promotionId, userActor(session.user), input.comment);
  }

  @Post('promotions/:promotionId/cancel')
  @HttpCode(200)
  async cancel(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('promotionId') promotionId: string,
  ): Promise<PromotionDetail> {
    const role = await this.requirePromotion(session, workspaceId, promotionId, 'staging:write');
    const requester = await this.promotions.requesterOf(workspaceId, promotionId);
    // Cancelar o pedido de outra pessoa é decisão de revisor.
    if (requester !== session.user.id && !can(role, 'promotion:approve'))
      await this.access.require(session.user.id, workspaceId, 'promotion:approve');
    return this.promotions.cancel(workspaceId, promotionId, userActor(session.user));
  }

  private async requirePromotion(
    session: UserSession,
    workspaceId: string,
    promotionId: string,
    permission: Permission,
  ) {
    await this.access.require(session.user.id, workspaceId, permission);
    const pageId = await this.promotions.pageOf(workspaceId, promotionId);
    return this.access.requirePage(session.user.id, workspaceId, pageId, permission);
  }
}
