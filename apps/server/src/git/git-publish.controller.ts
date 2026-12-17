import {
  BadGatewayException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  GIT_PROVIDERS,
  GIT_WORKSPACE_SCOPE,
  gitTargetSchema,
  type GitProvider,
  type GitPublishing,
  type GitRepositoryOption,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { GitError } from './git-host.js';
import { GitPublishService } from './git-publish.service.js';

/**
 * Envio do Publicado para o Git (ADR 0032): só quem tem `workspace:manage`. `:scope` é o id de um
 * space ou `workspace`, para o workspace inteiro.
 */
@Controller('workspaces/:workspaceId/git')
export class GitPublishController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly git: GitPublishService,
  ) {}

  @Get()
  async view(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<GitPublishing> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.git.view(workspaceId);
  }

  @Get('repositories/:provider')
  async repositories(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('provider') provider: string,
  ): Promise<GitRepositoryOption[]> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    if (!(GIT_PROVIDERS as readonly string[]).includes(provider))
      throw new NotFoundException('Integração desconhecida');
    try {
      return await this.git.repositories(workspaceId, provider as GitProvider);
    } catch (error) {
      if (error instanceof GitError)
        throw new BadGatewayException({ code: error.code, message: error.detail ?? error.code });
      throw error;
    }
  }

  @Put('targets/:scope')
  async configure(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('scope') scope: string,
    @Body() body: unknown,
  ): Promise<GitPublishing> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.git.configure(
      workspaceId,
      spaceOf(scope),
      parseBody(gitTargetSchema, body),
      userActor(session.user),
    );
    return this.git.view(workspaceId);
  }

  @Delete('targets/:scope')
  async remove(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('scope') scope: string,
  ): Promise<GitPublishing> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.git.remove(workspaceId, spaceOf(scope), userActor(session.user));
    return this.git.view(workspaceId);
  }

  /** "Enviar tudo agora": 202, o andamento chega pelos avisos ao vivo. */
  @Post('targets/:scope/sync')
  @HttpCode(202)
  async sync(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('scope') scope: string,
  ): Promise<GitPublishing> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.git.request(workspaceId, spaceOf(scope));
    return this.git.view(workspaceId);
  }
}

const spaceOf = (scope: string) => (scope === GIT_WORKSPACE_SCOPE ? null : scope);
