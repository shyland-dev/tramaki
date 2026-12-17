import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { MAX_ATTACHMENT_BYTES, type AttachmentInfo } from '@tramaki/shared';
import type { Request, Response } from 'express';
import { readBody } from '../common/read-body.js';
import { WikiService } from '../pages/wiki.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { AttachmentsService, type AttachmentMeta } from './attachments.service.js';

/** Imagens e anexos (ADR 0033): enviar exige `staging:write`; abrir, ver o space da página. */
@Controller()
export class AttachmentsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly wiki: WikiService,
    private readonly attachments: AttachmentsService,
  ) {}

  /** O corpo é o arquivo, sempre como `application/octet-stream` (o tipo sai do conteúdo). */
  @Post('workspaces/:workspaceId/pages/:pageId/attachments')
  async upload(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('pageId') pageId: string,
    @Query('name') name: string | undefined,
    @Req() request: Request,
  ): Promise<AttachmentInfo> {
    await this.access.requirePage(session.user.id, workspaceId, pageId, 'staging:write');
    await this.wiki.getPage(workspaceId, pageId);
    if (!request.is('application/octet-stream'))
      throw new UnsupportedMediaTypeException('Envie o arquivo como application/octet-stream.');
    const limit = MAX_ATTACHMENT_BYTES / 1024 / 1024;
    const data = await readBody(
      request,
      MAX_ATTACHMENT_BYTES,
      `O arquivo passa do limite de ${limit} MB.`,
    );
    if (!data.length) throw new BadRequestException('O arquivo está vazio.');
    return this.attachments.create({
      workspaceId,
      pageId,
      userId: session.user.id,
      name: typeof name === 'string' ? name : '',
      data,
    });
  }

  @Get('attachments/:id')
  async open(
    @Session() session: UserSession,
    @Param('id') id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const found = await this.attachments.find(id);
    if (!found) throw new NotFoundException('Arquivo não encontrado');
    await this.access.requirePage(
      session.user.id,
      found.workspaceId,
      found.pageId,
      'production:read',
    );
    await sendAttachment(request, response, found, () => this.attachments.read(id));
  }
}

/**
 * Responde o arquivo sem deixar que ele aja como página do Tramaki: tipo só de imagem conferida, sem
 * adivinhação do navegador e com CSP que isola (um SVG pode ter script). Só imagem comum abre na aba; o
 * resto baixa.
 */
export async function sendAttachment(
  request: Request,
  response: Response,
  found: AttachmentMeta,
  read: () => Promise<Buffer | null>,
): Promise<void> {
  const inline = found.type.startsWith('image/') && found.type !== 'image/svg+xml';
  const ascii = found.name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(found.name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16)}`,
  );
  response.set({
    'Content-Type': found.type,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // O conteúdo não muda, mas o acesso sim: o navegador pergunta sempre, e a resposta é curta (304).
    'Cache-Control': 'private, no-cache',
    ETag: `"${found.blobSha}"`,
  });
  if (request.fresh) {
    response.status(304).end();
    return;
  }
  const data = await read();
  if (!data) throw new NotFoundException('Arquivo não encontrado');
  response.send(data);
}
