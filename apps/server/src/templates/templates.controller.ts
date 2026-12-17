import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { templateCreateSchema, type PageTemplate } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { TemplatesService } from './templates.service.js';

/**
 * Modelos do workspace (ADR 0038): quem escreve páginas vê e usa todos. Para salvar um, a pessoa também
 * precisa poder editar a página de origem.
 */
@Controller('workspaces/:workspaceId/templates')
export class TemplatesController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly templates: TemplatesService,
  ) {}

  @Get()
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<PageTemplate[]> {
    const role = await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.templates.list(workspaceId, session.user.id, role);
  }

  @Post()
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() raw: unknown,
  ): Promise<PageTemplate> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    const input = parseBody(templateCreateSchema, raw);
    await this.access.requirePage(session.user.id, workspaceId, input.pageId, 'staging:write');
    return this.templates.create(workspaceId, input, session.user);
  }

  @Delete(':templateId')
  @HttpCode(204)
  async remove(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('templateId') templateId: string,
  ): Promise<void> {
    const role = await this.access.require(session.user.id, workspaceId, 'staging:write');
    await this.templates.remove(workspaceId, templateId, session.user, role);
  }
}
