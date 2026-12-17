import { Body, Controller, Get, NotFoundException, Param, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  rolePermissionSchema,
  type RoleRestrictions,
  type WorkspaceAccess as WorkspaceAccessResponse,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { RoleRestrictionsService } from './role-restrictions.service.js';
import { WorkspaceAccess } from './workspace-access.service.js';

@Controller('workspaces/:workspaceId')
export class WorkspacesController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly restrictions: RoleRestrictionsService,
  ) {}

  /** Papel e permissões de domínio do usuário no workspace (o web usa para mostrar ações). */
  @Get('me')
  async me(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WorkspaceAccessResponse> {
    const grant = await this.access.grantOf(session.user.id, workspaceId);
    if (!grant) throw new NotFoundException('Workspace não encontrado');
    return { workspaceId, ...grant };
  }

  /** O que os admins tiraram de cada papel (ADR 0031). */
  @Get('roles')
  async roles(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<RoleRestrictions> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.restrictions.list(workspaceId);
  }

  /** Liga ou desliga uma permissão de um papel. Vale na hora, para todos com esse papel. */
  @Put('roles')
  async setRole(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ): Promise<RoleRestrictions> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.restrictions.set(
      workspaceId,
      parseBody(rolePermissionSchema, body),
      userActor(session.user),
    );
    return this.restrictions.list(workspaceId);
  }
}
