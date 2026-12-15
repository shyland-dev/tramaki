import { Controller, Get, Param, Query } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { searchQuerySchema, type SearchHit } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { SearchService } from './search.service.js';

/** Busca do workspace: `?q=`, `?stage=staging|production` (padrão staging) e `?mode=text|semantic`. */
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
    const { q, stage, mode } = parseBody(searchQuerySchema, query);
    const { hiddenSpaces } = await this.access.scope(
      session.user.id,
      workspaceId,
      stage === 'production' ? 'production:read' : 'staging:read',
    );
    return mode === 'semantic'
      ? this.searchService.semantic(workspaceId, q, stage, hiddenSpaces)
      : this.searchService.search(workspaceId, q, stage, hiddenSpaces);
  }
}
