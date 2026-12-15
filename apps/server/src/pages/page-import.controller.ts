import {
  BadRequestException,
  Body,
  Controller,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  MAX_NOTION_ZIP_BYTES,
  pageImportSchema,
  type NotionImportResult,
  type PageNode,
} from '@tramaki/shared';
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
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:write');
    return this.imports.import(
      workspaceId,
      spaceId,
      session.user.id,
      userActor(session.user),
      parseBody(pageImportSchema, body),
    );
  }

  /** Import do Notion (ADR 0022): o corpo é o .zip do export, sem JSON (`?parentId=` opcional). */
  @Post('import/notion')
  async importNotion(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('spaceId') spaceId: string,
    @Query('parentId') parentId: string | undefined,
    @Req() request: Request,
  ): Promise<NotionImportResult> {
    await this.access.requireSpace(session.user.id, workspaceId, spaceId, 'staging:write');
    const zip = await readBody(request, MAX_NOTION_ZIP_BYTES);
    return this.imports.importNotion(
      workspaceId,
      spaceId,
      session.user.id,
      userActor(session.user),
      parentId || null,
      zip,
    );
  }
}

/** Lê o corpo cru (o body parser só trata JSON), parando no limite. */
async function readBody(request: Request, limit: number): Promise<Buffer> {
  const declared = Number(request.headers['content-length'] ?? 0);
  if (declared > limit) throw tooLarge(limit);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw tooLarge(limit);
    chunks.push(chunk);
  }
  if (!size) throw new BadRequestException('Envie o arquivo .zip exportado do Notion.');
  return Buffer.concat(chunks);
}

function tooLarge(limit: number): PayloadTooLargeException {
  return new PayloadTooLargeException(
    `O arquivo passa de ${limit / 1024 / 1024} MB. Exporte do Notion em partes menores.`,
  );
}
