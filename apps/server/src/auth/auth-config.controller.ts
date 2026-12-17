import { Controller, Get, Inject } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Db } from '@tramaki/db';
import type { AuthConfig } from '@tramaki/shared';
import { readSettings } from '../admin/instance-settings.js';
import { DB } from '../db/db.token.js';
import { AUTH_CONFIG } from './auth-config.js';

// Público: as telas de login e cadastro usam para mostrar os botões e mensagens certos.
@AllowAnonymous()
@Controller('auth-config')
export class AuthConfigController {
  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  async get(): Promise<AuthConfig> {
    // O cadastro é a única parte que muda sem reiniciar o server (/admin).
    const { signup } = await readSettings(this.db);
    return { ...this.config, signup };
  }
}
