import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  COLLAB_SECRET_HEADER,
  type CollabSession,
  type SessionAccess,
  type SessionDiff,
  type SessionClosed,
} from '@tramaki/shared';
import type { Response } from 'express';
import { userActor } from '../audit/audit.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { COLLAB_SECRET } from './collab-secret.js';
import { SessionsService } from './sessions.service.js';

// Sessões colaborativas de uma página de Staging (issue #23).
@Controller()
export class SessionsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly sessions: SessionsService,
    @Inject(COLLAB_SECRET) private readonly collabSecret: string,
  ) {}

  /** Sessão aberta da página (null se não houver). */
  @Get('workspaces/:workspaceId/pages/:pageId/session')
  async current(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ session: CollabSession | null }> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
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
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:write');
    const result = await this.sessions.start(workspaceId, pageId, userActor(session.user));
    response.status(result.created ? 201 : 200);
    return result.session;
  }

  /** Diff do que a sessão mudou (para a auditoria). */
  @Get('workspaces/:workspaceId/sessions/:sessionId/diff')
  async diff(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
  ): Promise<SessionDiff> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    const pageId = await this.sessions.pageOf(workspaceId, sessionId);
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    return this.sessions.diff(workspaceId, sessionId);
  }

  /**
   * Rota interna: o collab avisa que a última pessoa saiu. Sem login; só com o segredo compartilhado
   * (`COLLAB_SECRET`), comparado em tempo constante.
   */
  @Post('internal/collab/sessions/:sessionId/close')
  @AllowAnonymous()
  @HttpCode(200)
  close(
    @Param('sessionId') sessionId: string,
    @Headers(COLLAB_SECRET_HEADER) secret: string | undefined,
  ): Promise<SessionClosed> {
    const expected = Buffer.from(this.collabSecret);
    const given = Buffer.from(secret ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      throw new UnauthorizedException();
    return this.sessions.close(sessionId);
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
