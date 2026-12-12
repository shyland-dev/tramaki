import { Controller, Get, Inject } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { AuthConfig } from '@tramaki/shared';
import { AUTH_CONFIG } from './auth-config.js';

// Público: as telas de login e cadastro usam para mostrar os botões e mensagens certos.
@AllowAnonymous()
@Controller('auth-config')
export class AuthConfigController {
  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) {}

  @Get()
  get(): AuthConfig {
    return this.config;
  }
}
