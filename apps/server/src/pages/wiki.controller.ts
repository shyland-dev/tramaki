import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  pageCreateSchema,
  pageUpdateSchema,
  spaceCreateSchema,
  spaceUpdateSchema,
  type PageNode,
  type Space,
} from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { WikiService } from './wiki.service.js';

// Rotas de spaces e páginas (Staging). Leitura: staging:read; escrita: staging:write;
// excluir um space inteiro: workspace:manage.
@Controller('workspaces/:workspaceId')
export class WikiController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly wiki: WikiService,
  ) {}

  @Get('spaces')
  async listSpaces(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<Space[]> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.wiki.listSpaces(workspaceId);
  }

  @Post('spaces')
  async createSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ): Promise<Space> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.wiki.createSpace(workspaceId, parseBody(spaceCreateSchema, body));
  }

  @Get('spaces/:spaceId')
  async getSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<Space> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.wiki.getSpace(workspaceId, spaceId);
  }

  @Patch('spaces/:spaceId')
  async updateSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<Space> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.wiki.updateSpace(workspaceId, spaceId, parseBody(spaceUpdateSchema, body));
  }

  @Delete('spaces/:spaceId')
  @HttpCode(204)
  async deleteSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.wiki.deleteSpace(workspaceId, spaceId);
  }

  @Get('spaces/:spaceId/pages')
  async listPages(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<PageNode[]> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.wiki.listPages(workspaceId, spaceId);
  }

  @Post('spaces/:spaceId/pages')
  async createPage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<PageNode> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.wiki.createPage(
      workspaceId,
      spaceId,
      session.user.id,
      parseBody(pageCreateSchema, body),
    );
  }

  @Get('pages/:pageId')
  async getPage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PageNode> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.wiki.getPage(workspaceId, pageId);
  }

  @Patch('pages/:pageId')
  async updatePage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
  ): Promise<PageNode> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.wiki.updatePage(workspaceId, pageId, parseBody(pageUpdateSchema, body));
  }

  @Delete('pages/:pageId')
  @HttpCode(204)
  async deletePage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    await this.wiki.deletePage(workspaceId, pageId);
  }
}
