import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  publicLinksSchema,
  type PagePublicLink,
  type PublicLinks,
  type SharedPage,
} from '@tramaki/shared';
import { collectAttachments, publicDocument } from '@tramaki/shared/editor';
import type { Request, Response } from 'express';
import { sendAttachment } from '../attachments/attachments.controller.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { PublicLinksService } from './public-links.service.js';

/** Links públicos (ADR 0041): o admin permite no workspace; quem aprova publicações cria e revoga. */
@Controller('workspaces/:workspaceId')
export class PublicLinksController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly links: PublicLinksService,
  ) {}

  @Get('public-links')
  async settings(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<PublicLinks> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.links.settings(workspaceId);
  }

  @Put('public-links')
  async setEnabled(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ): Promise<PublicLinks> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const { enabled } = parseBody(publicLinksSchema, body);
    await this.links.setEnabled(workspaceId, enabled, userActor(session.user));
    return this.links.settings(workspaceId);
  }

  @Get('pages/:pageId/public-link')
  async get(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PagePublicLink> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'promotion:approve');
    return this.links.get(workspaceId, pageId);
  }

  @Post('pages/:pageId/public-link')
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PagePublicLink> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'promotion:approve');
    return this.links.create(workspaceId, pageId, userActor(session.user));
  }

  @Delete('pages/:pageId/public-link')
  async revoke(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ ok: true }> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'promotion:approve');
    await this.links.revoke(workspaceId, pageId, userActor(session.user));
    return { ok: true };
  }
}

/**
 * O que abre sem conta. Link errado, revogado ou bloqueado responde sempre o mesmo 404, para não dizer
 * se a página existe.
 */
@Controller('public/:token')
@AllowAnonymous()
export class SharedPageController {
  constructor(
    private readonly links: PublicLinksService,
    private readonly attachments: AttachmentsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async page(@Param('token') token: string): Promise<SharedPage> {
    const { title, content, publishedAt } = await this.open(token);
    return { title, content: publicDocument(content), publishedAt: publishedAt.toISOString() };
  }

  /** Só os arquivos que estão na versão publicada, e não os do rascunho ou de outras páginas. */
  @Get('attachments/:id')
  @Header('X-Robots-Tag', 'noindex')
  async attachment(
    @Param('token') token: string,
    @Param('id') id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { workspaceId, content } = await this.open(token);
    const found = collectAttachments(content).has(id) ? await this.attachments.find(id) : null;
    if (found?.workspaceId !== workspaceId) throw new NotFoundException('Arquivo não encontrado');
    await sendAttachment(request, response, found, () => this.attachments.read(id));
  }

  private async open(token: string) {
    const shared = await this.links.open(token);
    if (!shared) throw new NotFoundException('Este link não existe ou foi desativado.');
    return shared;
  }
}
