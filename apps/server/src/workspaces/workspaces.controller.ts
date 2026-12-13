import { Controller, Get, Param } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { permissionsOf, type WorkspaceAccess as WorkspaceAccessResponse } from '@tramaki/shared';
import { WorkspaceAccess } from './workspace-access.service.js';

@Controller('workspaces/:workspaceId')
export class WorkspacesController {
  constructor(private readonly access: WorkspaceAccess) {}

  /** Papel e permissões de domínio do usuário no workspace (o web usa para mostrar ações). */
  @Get('me')
  async me(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WorkspaceAccessResponse> {
    const role = await this.access.require(session.user.id, workspaceId, 'production:read');
    return { workspaceId, role, permissions: permissionsOf(role) };
  }
}
