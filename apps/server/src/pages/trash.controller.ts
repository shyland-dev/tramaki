import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { can, type PageNode, type Space, type TrashItem } from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { TrashService } from './trash.service.js';

/** Lixeira (ADR 0034): quem pode excluir pode restaurar. Space inteiro, só quem gerencia o workspace. */
@Controller('workspaces/:workspaceId')
export class TrashController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly trash: TrashService,
  ) {}

  @Get('trash')
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<TrashItem[]> {
    const { role, hiddenSpaces } = await this.access.scope(
      session.user.id,
      workspaceId,
      'page:delete',
    );
    return (await this.trash.list(workspaceId)).filter(
      (item) =>
        !hiddenSpaces.has(item.spaceId) && (item.type === 'page' || can(role, 'workspace:manage')),
    );
  }

  @Post('trash/pages/:pageId/restore')
  @HttpCode(200)
  async restorePage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PageNode> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'page:delete');
    return this.trash.restorePage(workspaceId, pageId, userActor(session.user));
  }

  @Post('trash/spaces/:spaceId/restore')
  @HttpCode(200)
  async restoreSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<Space> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.trash.restoreSpace(workspaceId, spaceId, userActor(session.user));
  }
}
