import { Controller, Get } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';

// Dados do usuário logado. Exige sessão (guard global do AuthModule).
@Controller('me')
export class MeController {
  @Get()
  me(@Session() session: UserSession) {
    const { id, name, email, emailVerified, image } = session.user;
    return { id, name, email, emailVerified, image };
  }
}
