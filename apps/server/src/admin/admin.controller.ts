import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  adminListQuerySchema,
  adminUserUpdateSchema,
  brandingUpdateSchema,
  configUpdateSchema,
  instanceSettingsUpdateSchema,
  type AdminList,
  type AdminUser,
  type AdminWorkspace,
  type Branding,
  type ConfigGroupView,
  type InstanceEvent,
  type InstanceSettings,
  type InstanceStatus,
} from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { BrandingService } from '../branding/branding.service.js';
import { AdminService } from './admin.service.js';
import { ConfigService } from './config.service.js';
import { InstanceService } from './instance.service.js';
import { InstanceAdminGuard } from './instance-admin.guard.js';

/** Administração da instalação (ADR 0030). Toda rota daqui exige admin da instalação. */
@Controller('admin')
@UseGuards(InstanceAdminGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly instance: InstanceService,
    private readonly configs: ConfigService,
    private readonly branding: BrandingService,
  ) {}

  /** Marca da instalação (ADR 0044). */
  @Put('branding')
  updateBranding(@Session() session: UserSession, @Body() body: unknown): Promise<Branding> {
    return this.branding.update(userActor(session.user), parseBody(brandingUpdateSchema, body));
  }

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

  @Get('status')
  status(): Promise<InstanceStatus> {
    return this.instance.status();
  }

  @Get('settings')
  settings(): Promise<InstanceSettings> {
    return this.instance.settings();
  }

  @Patch('settings')
  updateSettings(
    @Session() session: UserSession,
    @Body() body: unknown,
  ): Promise<InstanceSettings> {
    return this.instance.updateSettings(
      userActor(session.user),
      parseBody(instanceSettingsUpdateSchema, body),
    );
  }

  @Get('events')
  events(@Query() query: unknown): Promise<AdminList<InstanceEvent>> {
    return this.instance.events(parseBody(adminListQuerySchema, query));
  }

  @Get('config')
  config(): ConfigGroupView[] {
    return this.configs.list();
  }

  @Put('config/:group')
  saveConfig(
    @Session() session: UserSession,
    @Param('group') group: string,
    @Body() body: unknown,
  ): Promise<ConfigGroupView> {
    const admin = { actor: userActor(session.user), email: session.user.email };
    return this.configs.save(admin, group, parseBody(configUpdateSchema, body).values);
  }

  @Delete('config/:group')
  removeConfig(
    @Session() session: UserSession,
    @Param('group') group: string,
  ): Promise<ConfigGroupView> {
    return this.configs.remove(userActor(session.user), group);
  }
}
