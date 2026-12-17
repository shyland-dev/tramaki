import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { LivePoll, WorkspaceChange } from '@tramaki/shared';
import type { Request, Response } from 'express';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { parseSince } from './live-channel.js';
import { workspaceChanges } from './workspace-events.js';

/**
 * Avisos do workspace (#162, ADR 0018): `event: change` com a categoria no `data`, por SSE ou por
 * consulta longa. Só para membros (o aviso não leva conteúdo). Unidirecional; a edição ao vivo continua no Hocuspocus.
 */
@Controller('workspaces/:workspaceId/events')
export class WorkspaceEventsController {
  constructor(private readonly access: WorkspaceAccess) {}

  @Get()
  async stream(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Res() res: Response,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'production:read');
    workspaceChanges.stream(workspaceId, res);
  }

  @Get('poll')
  async poll(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Query('since') since: unknown,
    @Req() req: Request,
  ): Promise<LivePoll<WorkspaceChange>> {
    await this.access.require(session.user.id, workspaceId, 'production:read');
    return workspaceChanges.poll(workspaceId, parseSince(since), req);
  }
}
