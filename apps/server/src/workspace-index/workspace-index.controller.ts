import { Controller, Get, Header, Param } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { indexToMarkdown, type WorkspaceIndex } from '@tramaki/shared';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { WorkspaceIndexService } from './workspace-index.service.js';

/**
 * Índice global do workspace: JSON para a tela "Mapa" e Markdown (`index.md`) para um agente de IA
 * pegar o contexto do workspace inteiro de uma vez. Quem lê o Staging lê o índice.
 */
@Controller('workspaces/:workspaceId')
export class WorkspaceIndexController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly index: WorkspaceIndexService,
  ) {}

  @Get('index')
  async json(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WorkspaceIndex> {
    const { hiddenSpaces } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    return this.index.build(workspaceId, hiddenSpaces);
  }

  @Get('index.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  async markdown(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<string> {
    const { hiddenSpaces } = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    const index = await this.index.build(workspaceId, hiddenSpaces);
    // Caminho relativo à raiz do app web (o domínio muda entre self-host e cloud).
    return indexToMarkdown(index, (pageId) => `/w/${index.workspace.slug}/p/${pageId}`);
  }
}
