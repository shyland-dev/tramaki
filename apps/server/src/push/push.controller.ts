import { Body, Controller, Delete, Get, HttpCode, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { pushRemoveSchema, pushSubscriptionSchema, type PushKey } from '@tramaki/shared';
import { parseBody } from '../common/validation.js';
import { PushService } from './push.service.js';

/** Avisos neste aparelho com o app fechado (ADR 0037): cada um liga e desliga o seu. */
@Controller('me/push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get()
  async key(): Promise<PushKey> {
    return { publicKey: await this.push.publicKey() };
  }

  @Put()
  @HttpCode(204)
  async subscribe(@Session() session: UserSession, @Body() raw: unknown): Promise<void> {
    await this.push.subscribe(parseBody(pushSubscriptionSchema, raw), {
      userId: session.user.id,
      sessionId: session.session.id,
    });
  }

  @Delete()
  @HttpCode(204)
  async remove(@Session() session: UserSession, @Body() raw: unknown): Promise<void> {
    await this.push.remove(parseBody(pushRemoveSchema, raw).endpoint, session.user.id);
  }
}
