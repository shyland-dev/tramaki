import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { AuthConfig } from '@tramaki/shared';
import type { Auth } from './auth/auth.js';
import { AUTH_CONFIG } from './auth/auth-config.js';
import { AuthConfigController } from './auth/auth-config.controller.js';
import { MeController } from './auth/me.controller.js';
import { HealthController } from './health/health.controller.js';

@Module({})
export class AppModule {
  // O AuthModule registra um guard global: toda rota exige sessão, salvo @AllowAnonymous().
  static forRoot(auth: Auth, authConfig: AuthConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [AuthModule.forRoot({ auth })],
      controllers: [HealthController, MeController, AuthConfigController],
      providers: [{ provide: AUTH_CONFIG, useValue: authConfig }],
    };
  }
}
