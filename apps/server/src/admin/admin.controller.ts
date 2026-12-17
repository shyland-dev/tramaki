import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  adminListQuerySchema,
  adminUserUpdateSchema,
  type AdminList,
  type AdminUser,
  type AdminWorkspace,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { AdminService } from './admin.service.js';
import { InstanceAdminGuard } from './instance-admin.guard.js';

/** Administração da instalação (ADR 0030). Toda rota daqui exige admin da instalação. */
@Controller('admin')
@UseGuards(InstanceAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('users')
  users(@Query() query: unknown): Promise<AdminList<AdminUser>> {
    return this.admin.users(parseBody(adminListQuerySchema, query));
  }

  @Patch('users/:userId')
  update(
    @Session() session: UserSession,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ): Promise<AdminUser> {
    return this.admin.update(
      userActor(session.user),
      userId,
      parseBody(adminUserUpdateSchema, body),
    );
  }

  @Delete('users/:userId/sessions')
  @HttpCode(204)
  endSessions(@Session() session: UserSession, @Param('userId') userId: string): Promise<void> {
    return this.admin.endSessions(userActor(session.user), userId);
  }

  @Get('workspaces')
  workspaces(@Query() query: unknown): Promise<AdminList<AdminWorkspace>> {
    return this.admin.workspaces(parseBody(adminListQuerySchema, query));
  }
}
