import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  pageCreateSchema,
  pageUpdateSchema,
  spaceAccessSchema,
  spaceCreateSchema,
  spaceUpdateSchema,
  type PageNode,
  type Space,
  type SpaceAccess,
  type SpacePerson,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { AuditService } from '../audit/audit.service.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { TemplatesService } from '../templates/templates.service.js';
import { WikiService } from './wiki.service.js';

// Rotas de spaces e páginas (Staging). Leitura: staging:read; escrita: staging:write;
// excluir um space inteiro e mudar quem o acessa: workspace:manage. Space restrito sem a pessoa
// (ADR 0025) responde 404 e some das listas. Toda escrita vira evento de auditoria.
@Controller('workspaces/:workspaceId')
export class WikiController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly wiki: WikiService,
    private readonly audit: AuditService,
    private readonly templates: TemplatesService,
    private readonly revisions: RevisionsService,
  ) {}

  @Get('spaces')
  async listSpaces(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<Space[]> {
    const { hiddenSpaces } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    return (await this.wiki.listSpaces(workspaceId)).filter((space) => !hiddenSpaces.has(space.id));
  }

  @Post('spaces')
  async createSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ): Promise<Space> {
    await this.access.require(session.user.id, workspaceId, 'space:create');
    const created = await this.wiki.createSpace(workspaceId, parseBody(spaceCreateSchema, body));
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'space.created',
      target: { type: 'space', id: created.id, label: created.name },
    });
    return created;
  }

  @Get('spaces/:spaceId')
  async getSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<Space> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:read');
    return this.wiki.getSpace(workspaceId, spaceId);
  }

  /** Quem vê o space e pode ser mencionado nas páginas dele. Só id e nome. */
  @Get('spaces/:spaceId/people')
  async spacePeople(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<SpacePerson[]> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:read');
    return this.wiki.spacePeople(workspaceId, spaceId);
  }

  @Get('spaces/:spaceId/access')
  async getSpaceAccess(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<SpaceAccess> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.wiki.spaceAccess(workspaceId, spaceId);
  }

  @Put('spaces/:spaceId/access')
  async setSpaceAccess(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<SpaceAccess> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const input = parseBody(spaceAccessSchema, body);
    const space = await this.wiki.getSpace(workspaceId, spaceId);
    const actor = userActor(session.user);
    const saved = await this.wiki.setSpaceAccess(workspaceId, spaceId, input, actor);
    await this.audit.record({
      workspaceId,
      actor,
      action: 'space.updated',
      target: { type: 'space', id: spaceId, label: space.name },
      data: { changes: ['access'], restricted: saved.restricted, people: saved.userIds.length },
    });
    return saved;
  }

  @Patch('spaces/:spaceId')
  async updateSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<Space> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:write');
    const input = parseBody(spaceUpdateSchema, body);
    const before = await this.wiki.getSpace(workspaceId, spaceId);
    const updated = await this.wiki.updateSpace(workspaceId, spaceId, input);
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'space.updated',
      target: { type: 'space', id: spaceId, label: updated.name },
      data: { from: before.name, changes: Object.keys(input) },
    });
    return updated;
  }

  @Delete('spaces/:spaceId')
  @HttpCode(204)
  async deleteSpace(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const before = await this.wiki.getSpace(workspaceId, spaceId);
    await this.wiki.deleteSpace(workspaceId, spaceId);
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'space.deleted',
      target: { type: 'space', id: spaceId, label: before.name },
    });
  }

  @Get('spaces/:spaceId/pages')
  async listPages(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
  ): Promise<PageNode[]> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:read');
    return this.wiki.listPages(workspaceId, spaceId);
  }

  @Post('spaces/:spaceId/pages')
  async createPage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<PageNode> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:write');
    const input = parseBody(pageCreateSchema, body);
    // Antes de criar: com o modelo excluído nesse meio-tempo, não sobra uma página vazia.
    const content = input.templateId
      ? await this.templates.content(workspaceId, input.templateId)
      : null;
    const created = await this.wiki.createPage(workspaceId, spaceId, session.user.id, input);
    const parent = created.parentId ? await this.wiki.getPage(workspaceId, created.parentId) : null;
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'page.created',
      target: { type: 'page', id: created.id, label: created.title },
      pageId: created.id,
      data: { spaceId, parentTitle: parent?.title ?? null },
    });
    if (content)
      await this.revisions.create({
        workspaceId,
        pageId: created.id,
        actor: userActor(session.user),
        origin: 'manual',
        content,
        baseRevisionId: null,
      });
    return created;
  }

  @Get('pages')
  async listAllPages(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<PageNode[]> {
    const { hiddenSpaces } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    return (await this.wiki.listAllPages(workspaceId)).filter(
      (page) => !hiddenSpaces.has(page.spaceId),
    );
  }

  @Get('pages/:pageId/backlinks')
  async backlinks(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PageNode[]> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    const { hiddenSpaces } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    return this.wiki.backlinks(workspaceId, pageId, hiddenSpaces);
  }

  @Get('pages/:pageId')
  async getPage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<PageNode> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:read');
    return this.wiki.getPage(workspaceId, pageId);
  }

  @Patch('pages/:pageId')
  async updatePage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
  ): Promise<PageNode> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:write');
    const input = parseBody(pageUpdateSchema, body);
    const before = await this.wiki.getPage(workspaceId, pageId);
    const updated = await this.wiki.updatePage(workspaceId, pageId, input);
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'page.updated',
      target: { type: 'page', id: pageId, label: updated.title },
      pageId,
      data: {
        from: before.title,
        changes: Object.keys(input),
        parentFrom: before.parentId,
        parentTo: updated.parentId,
      },
    });
    return updated;
  }

  @Delete('pages/:pageId')
  @HttpCode(204)
  async deletePage(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
  ): Promise<void> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'page:delete');
    const before = await this.wiki.getPage(workspaceId, pageId);
    await this.wiki.deletePage(workspaceId, pageId);
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'page.deleted',
      target: { type: 'page', id: pageId, label: before.title },
      pageId,
    });
  }
}
