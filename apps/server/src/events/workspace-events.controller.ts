import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Request, Response } from 'express';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { onChange } from './workspace-events.js';

/** Intervalo do comentário de keep-alive: abaixo dos 60 s de timeout padrão do nginx. */
const KEEP_ALIVE_MS = 25_000;

/**
 * Server-Sent Events do workspace (#162, ADR 0018): `event: change` com a categoria no `data`.
 * Só para membros. Unidirecional; a edição ao vivo continua no Hocuspocus.
 */
@Controller('workspaces/:workspaceId')
export class WorkspaceEventsController {
  constructor(private readonly access: WorkspaceAccess) {}

  @Get('events')
  async stream(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // nginx (imagem web) não segura a resposta em buffer.
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 5000\n\n');
    const off = onChange(workspaceId, (change) => res.write(`event: change\ndata: ${change}\n\n`));
    const keepAlive = setInterval(() => res.write(': ping\n\n'), KEEP_ALIVE_MS);
    req.on('close', () => {
      clearInterval(keepAlive);
      off();
    });
  }
}
