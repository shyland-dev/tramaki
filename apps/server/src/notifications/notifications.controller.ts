import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { notificationsReadSchema, type LivePoll, type NotificationList } from '@tramaki/shared';
import type { Request, Response } from 'express';
import { parseBody } from '../common/validation.js';
import { parseSince } from '../events/live-channel.js';
import { userNotices } from './notifications.js';
import { NotificationsService } from './notifications.service.js';

/** Notificações da pessoa logada (ADR 0028). */
@Controller('me')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  list(
    @Session() session: UserSession,
    @Query('unread') unread: unknown,
  ): Promise<NotificationList> {
    return this.notifications.list(session.user.id, unread === 'true');
  }

  @Post('notifications/read')
  @HttpCode(204)
  async read(@Session() session: UserSession, @Body() body: unknown): Promise<void> {
    const { ids, read } = parseBody(notificationsReadSchema, body);
    await this.notifications.setRead(session.user.id, read, ids);
  }

  /** Avisos da pessoa por SSE: `event: notification` quando a lista muda. Sem conteúdo. */
  @Get('events')
  stream(@Session() session: UserSession, @Res() res: Response): void {
    userNotices.stream(session.user.id, res);
  }

  /** Os mesmos avisos por consulta longa, para quando o proxy segura o SSE. */
  @Get('events/poll')
  poll(
    @Session() session: UserSession,
    @Query('since') since: unknown,
    @Req() req: Request,
  ): Promise<LivePoll<'1'>> {
    return userNotices.poll(session.user.id, parseSince(since), req);
  }
}
