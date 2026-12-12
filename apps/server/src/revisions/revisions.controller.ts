import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  revisionCreateSchema,
  type PageNode,
  type Revision,
  type RevisionDiff,
  type RevisionSummary,
  type StagingDraft,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WikiService } from '../pages/wiki.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { RevisionsService } from './revisions.service.js';

// Staging de uma página: conteúdo atual, histórico e salvamento manual (gera revisão origin=manual).
@Controller('workspaces/:workspaceId/pages/:pageId')
export class RevisionsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly wiki: WikiService,
    private readonly revisions: RevisionsService,
    private readonly sessions: SessionsService,
  ) {}

  /**
   * Página com a revisão mais recente e o rascunho (conteúdo da sessão mais recente, ADR 0008).
   * O que está em edição é o rascunho; a revisão é o que foi enviado para revisão por último.
   */
  @Get('staging')
  async staging(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<{ page: PageNode; revision: Revision | null; draft: StagingDraft | null }> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    const page = await this.wiki.getPage(workspaceId, pageId);
    const [revision, draft] = await Promise.all([
      this.revisions.get(workspaceId, pageId, null),
      this.sessions.draft(workspaceId, pageId),
    ]);
    return { page, revision, draft };
  }

  @Get('revisions')
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<RevisionSummary[]> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.revisions.list(workspaceId, pageId);
  }

  /** Diff do Markdown: `from` vazio = página vazia; `to` vazio = revisão mais recente. */
  @Get('diff')
  async diff(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<RevisionDiff> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.revisions.diff(workspaceId, pageId, from || null, to || null);
  }

  @Get('revisions/:revisionId')
  async get(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Param('revisionId') revisionId: string,
  ): Promise<Revision> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return (await this.revisions.get(workspaceId, pageId, revisionId))!;
  }

  @Post('revisions')
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
  ): Promise<Revision> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    const input = parseBody(revisionCreateSchema, body);
    return this.revisions.create({
      workspaceId,
      pageId,
      actor: userActor(session.user),
      origin: 'manual',
      content: input.content,
      baseRevisionId: input.baseRevisionId,
    });
  }
}
