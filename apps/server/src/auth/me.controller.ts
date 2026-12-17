import { Controller, Get } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Me } from '@tramaki/shared';
import { InstanceAccess } from '../admin/instance-admin.guard.js';

// Dados do usuário logado. Exige sessão (guard global do AuthModule).
@Controller('me')
export class MeController {
  constructor(private readonly instance: InstanceAccess) {}

  @Get()
  async me(@Session() session: UserSession): Promise<Me> {
    const { id, name, email, emailVerified, image } = session.user;
    return {
      id,
      name,
      email,
      emailVerified,
      image,
      admin: await this.instance.isAdmin(session.user),
      canCreateWorkspaces: await this.instance.canCreateWorkspaces(session.user),
    };
  }
}
