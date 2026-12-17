import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { webhookCreateSchema, webhookUpdateSchema, type WebhookList } from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { WebhooksService } from './webhooks.service.js';

/** Avisos para Slack, Discord, Teams ou uma URL (ADR 0042): só quem tem `workspace:manage`. */
@Controller('workspaces/:workspaceId/webhooks')
export class WebhooksController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly webhooks: WebhooksService,
  ) {}

  @Get()
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WebhookList> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.webhooks.list(workspaceId);
  }

  @Post()
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ): Promise<WebhookList> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const input = parseBody(webhookCreateSchema, body);
    return this.webhooks.create(workspaceId, input, userActor(session.user));
  }

  @Put(':id')
  async update(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<WebhookList> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const input = parseBody(webhookUpdateSchema, body);
    return this.webhooks.update(workspaceId, id, input, userActor(session.user));
  }

  @Delete(':id')
  async remove(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
  ): Promise<WebhookList> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.webhooks.remove(workspaceId, id, userActor(session.user));
  }

  @Post(':id/test')
  @HttpCode(200)
  async test(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
  ): Promise<WebhookList> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    return this.webhooks.test(workspaceId, id);
  }
}
