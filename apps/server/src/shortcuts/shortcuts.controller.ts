import { Body, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { pageMarksSchema, type PageMarks, type Shortcuts } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WikiService } from '../pages/wiki.service.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { ShortcutsService } from './shortcuts.service.js';

/** Atalhos de cada pessoa (ADR 0040): quem vê a página, mesmo só a publicada, marca para si. */
@Controller('workspaces/:workspaceId')
export class ShortcutsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly wiki: WikiService,
    private readonly promotions: PromotionsService,
    private readonly shortcuts: ShortcutsService,
  ) {}

  @Get('shortcuts')
  async list(
    @Session() { user }: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<Shortcuts> {
    const { hiddenSpaces } = await this.access.scope(user.id, workspaceId, 'production:read');
    const published = await this.publishedOnly(user.id, workspaceId);
    return this.shortcuts.list(workspaceId, user.id, { hiddenSpaces, published });
  }

  /** A pessoa abriu a página: vai para as recentes. Devolve o que ela já tinha marcado. */
  @Post('pages/:pageId/opened')
  async opened(
    @Session() { user }: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PageMarks> {
    await this.requireVisible(user.id, workspaceId, pageId);
    return this.shortcuts.mark(workspaceId, pageId, user.id, { openedAt: new Date() });
  }

  @Put('pages/:pageId/marks')
  async mark(
    @Session() { user }: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() raw: unknown,
  ): Promise<PageMarks> {
    await this.requireVisible(user.id, workspaceId, pageId);
    const change = parseBody(pageMarksSchema, raw);
    return this.shortcuts.mark(workspaceId, pageId, user.id, change);
  }

  private async publishedOnly(userId: string, workspaceId: string): Promise<boolean> {
    const grant = await this.access.grantOf(userId, workspaceId);
    return !grant?.permissions.includes('staging:read');
  }

  private async requireVisible(userId: string, workspaceId: string, pageId: string): Promise<void> {
    await this.access.requirePage(userId, workspaceId, pageId, 'production:read');
    await this.wiki.getPage(workspaceId, pageId);
    if (
      (await this.publishedOnly(userId, workspaceId)) &&
      !(await this.promotions.production(workspaceId, pageId))
    )
      throw new NotFoundException('Página não encontrada');
  }
}
