import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  commentCreateSchema,
  commentReplySchema,
  commentResolveSchema,
  type CommentThread,
} from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { CommentsService } from './comments.service.js';

/**
 * Comentários (ADR 0036): quem vê o rascunho da página lê, comenta e resolve, inclusive o Leitor. Quem só
 * vê o Publicado fica de fora, porque o comentário cita o texto do rascunho.
 */
@Controller('workspaces/:workspaceId/pages/:pageId/comments')
export class CommentsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly comments: CommentsService,
  ) {}

  @Get()
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<CommentThread[]> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    return this.comments.list(workspaceId, pageId);
  }

  @Post()
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() raw: unknown,
  ): Promise<CommentThread> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    const input = parseBody(commentCreateSchema, raw);
    return this.comments.create(workspaceId, pageId, input, session.user);
  }

  @Post(':threadId/replies')
  async reply(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Param('threadId') threadId: string,
    @Body() raw: unknown,
  ): Promise<CommentThread> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    const { body } = parseBody(commentReplySchema, raw);
    return this.comments.reply(workspaceId, pageId, threadId, body, session.user);
  }

  @Put(':threadId/resolved')
  async resolve(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Param('threadId') threadId: string,
    @Body() raw: unknown,
  ): Promise<CommentThread> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    const { resolved } = parseBody(commentResolveSchema, raw);
    return this.comments.setResolved(workspaceId, pageId, threadId, resolved, session.user);
  }

  @Delete('messages/:commentId')
  @HttpCode(204)
  async remove(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Param('commentId') commentId: string,
  ): Promise<void> {
    const role = await this.access.requirePage(
      session.user.id,
      workspaceId,
      pageId,
      'staging:read',
    );
    await this.comments.remove(workspaceId, pageId, commentId, session.user, role);
  }
}
