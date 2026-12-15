import { Controller, Get, Param, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { searchQuerySchema, type SearchHit } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { SearchService } from './search.service.js';

/** Busca do workspace: `?q=` e `?stage=staging|production` (padrão staging). */
@Controller('workspaces/:workspaceId/search')
export class SearchController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly searchService: SearchService,
  ) {}

  @Get()
  async search(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Query() query: unknown,
  ): Promise<SearchHit[]> {
    const { q, stage } = parseBody(searchQuerySchema, query);
    const { hiddenSpaces } = await this.access.scope(
      session.user.id,
      workspaceId,
      stage === 'production' ? 'production:read' : 'staging:read',
    );
    return this.searchService.search(workspaceId, q, stage, hiddenSpaces);
  }
}
