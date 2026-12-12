import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  sessionFinalizeSchema,
  type CollabSession,
  type SessionAccess,
  type SessionFinalized,
} from '@tramaki/shared';
import type { Response } from 'express';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { SessionsService } from './sessions.service.js';

// Sessões colaborativas de uma página de Staging (issue #23).
@Controller()
export class SessionsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly sessions: SessionsService,
  ) {}

  /** Sessão aberta da página (null se não houver). */
  @Get('workspaces/:workspaceId/pages/:pageId/session')
  async current(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ session: CollabSession | null }> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return { session: await this.sessions.current(workspaceId, pageId) };
  }

  /** Abre a sessão (201) ou devolve a que já está aberta (200). */
  @Post('workspaces/:workspaceId/pages/:pageId/session')
  async start(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CollabSession> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    const result = await this.sessions.start(workspaceId, pageId, userActor(session.user));
    response.status(result.created ? 201 : 200);
    return result.session;
  }

  @Post('workspaces/:workspaceId/sessions/:sessionId/finalize')
  async finalize(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
  ): Promise<SessionFinalized> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    const { update } = parseBody(sessionFinalizeSchema, body);
    return this.sessions.finalize(
      workspaceId,
      sessionId,
      userActor(session.user),
      new Uint8Array(Buffer.from(update, 'base64')),
    );
  }

  /**
   * Chamado pelo collab no `onAuthenticate`, repassando o cookie de quem conecta. Responde quem é a
   * pessoa e se pode editar; 404 se não pode ver, 409 se a sessão já fechou.
   */
  @Get('collab/sessions/:sessionId/access')
  accessFor(
    @Session() session: UserSession,
    @Param('sessionId') sessionId: string,
  ): Promise<SessionAccess> {
    return this.sessions.accessFor(sessionId, session.user);
  }
}
