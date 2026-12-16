import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { notificationsReadSchema, type NotificationList } from '@tramaki/shared';
import type { Request, Response } from 'express';
import { parseBody } from '../common/validation.js';
import { onUserNotice } from './notifications.js';
import { NotificationsService } from './notifications.service.js';

/** Keep-alive abaixo dos 60 s de timeout padrão do nginx (o mesmo do SSE do workspace). */
const KEEP_ALIVE_MS = 25_000;

/** Notificações da pessoa logada (ADR 0028). */
@Controller('me')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  list(@Session() session: UserSession): Promise<NotificationList> {
    return this.notifications.list(session.user.id);
  }

  @Post('notifications/read')
  @HttpCode(204)
  async read(@Session() session: UserSession, @Body() body: unknown): Promise<void> {
    const { ids } = parseBody(notificationsReadSchema, body);
    await this.notifications.markRead(session.user.id, ids);
  }

  /** SSE da pessoa: `event: notification` quando a lista muda. Sem conteúdo. */
  @Get('events')
  stream(@Session() session: UserSession, @Req() req: Request, @Res() res: Response): void {
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 5000\n\n');
    const off = onUserNotice(session.user.id, () => res.write('event: notification\ndata: 1\n\n'));
    const keepAlive = setInterval(() => res.write(': ping\n\n'), KEEP_ALIVE_MS);
    req.on('close', () => {
      clearInterval(keepAlive);
      off();
    });
  }
}
