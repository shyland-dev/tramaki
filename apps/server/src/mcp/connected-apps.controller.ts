import { Controller, Delete, Get, HttpCode, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { revokeAppQuerySchema, type ConnectedApps } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { ConnectedAppsService } from './connected-apps.service.js';
import { McpService } from './mcp.service.js';

/** Tela "Conectar agentes": URL do MCP e apps autorizados pela pessoa logada. */
@Controller('me/agents')
export class ConnectedAppsController {
  constructor(
    private readonly apps: ConnectedAppsService,
    private readonly mcp: McpService,
  ) {}

  @Get()
  async list(@Session() session: UserSession): Promise<ConnectedApps> {
    return { mcpUrl: this.mcp.resource ?? null, apps: await this.apps.list(session.user.id) };
  }

  @Delete()
  @HttpCode(204)
  async revoke(@Session() session: UserSession, @Query() query: unknown): Promise<void> {
    const { clientId } = parseBody(revokeAppQuerySchema, query);
    await this.apps.revoke(session.user.id, clientId);
  }
}
