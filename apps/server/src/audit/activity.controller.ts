import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { activityQuerySchema, can, type AuditEvent } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { AuditService } from './audit.service.js';

// Atividade do workspace (ou de uma página, com ?pageId=). Quem lê o Staging vê spaces, páginas e
// revisões; eventos de membros e convites só para quem gerencia membros.
@Controller('workspaces/:workspaceId/activity')
export class ActivityController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Query() raw: unknown,
  ): Promise<AuditEvent[]> {
    const query = parseBody(activityQuerySchema, raw);
    const scope = await this.access.scope(session.user.id, workspaceId, 'staging:read');
    if (query.pageId && scope.hiddenPages.has(query.pageId))
      throw new NotFoundException('Página não encontrada');
    return this.audit.list(workspaceId, query, can(scope.role, 'members:manage'), scope);
  }
}
