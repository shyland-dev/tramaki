import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { userActor } from '../audit/audit.js';
import { SpaceInvitationsService } from './space-invitations.service.js';

/** Convites para space restrito da pessoa logada (ADR 0028). Quem convida usa `spaces/:id/access`. */
@Controller('me/space-invitations')
export class SpaceInvitationsController {
  constructor(private readonly invitations: SpaceInvitationsService) {}

  @Post(':id/accept')
  @HttpCode(204)
  accept(@Session() session: UserSession, @Param('id') id: string): Promise<void> {
    return this.invitations.answer(session.user.id, id, true, userActor(session.user));
  }

  @Post(':id/reject')
  @HttpCode(204)
  reject(@Session() session: UserSession, @Param('id') id: string): Promise<void> {
    return this.invitations.answer(session.user.id, id, false, userActor(session.user));
  }
}
