import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { Auth } from './auth/auth.js';
import { HealthController } from './health/health.controller.js';
import { MeController } from './auth/me.controller.js';

@Module({})
export class AppModule {
  // O AuthModule registra um guard global: toda rota exige sessão, salvo @AllowAnonymous().
  static forRoot(auth: Auth): DynamicModule {
    return {
      module: AppModule,
      imports: [AuthModule.forRoot({ auth })],
      controllers: [HealthController, MeController],
    };
  }
}
