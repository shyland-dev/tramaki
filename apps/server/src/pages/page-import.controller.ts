import { Body, Controller, Param, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { pageImportSchema, type PageNode } from '@tramaki/shared';
import { userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { PageImportService } from './page-import.service.js';

// Importar arquivos .md como páginas do Staging (issue #128). Exige staging:write.
@Controller('workspaces/:workspaceId/spaces/:spaceId')
export class PageImportController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly imports: PageImportService,
  ) {}

  @Post('import')
  async import(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Body() body: unknown,
  ): Promise<PageNode[]> {
    await this.access.require(session.user.id, workspaceId, 'staging:write');
    return this.imports.import(
      workspaceId,
      spaceId,
      session.user.id,
      userActor(session.user),
      parseBody(pageImportSchema, body),
    );
  }
}
