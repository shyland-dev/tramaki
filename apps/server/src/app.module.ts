import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { Db } from '@tramaki/db';
import type { AuthConfig } from '@tramaki/shared';
import type { Auth } from './auth/auth.js';
import { AUTH_CONFIG } from './auth/auth-config.js';
import { AuthConfigController } from './auth/auth-config.controller.js';
import { MeController } from './auth/me.controller.js';
import { DB } from './db/db.token.js';
import { HealthController } from './health/health.controller.js';
import { WikiController } from './pages/wiki.controller.js';
import { WikiService } from './pages/wiki.service.js';
import { WorkspaceAccess } from './workspaces/workspace-access.service.js';
import { WorkspacesController } from './workspaces/workspaces.controller.js';

export interface AppDeps {
  auth: Auth;
  authConfig: AuthConfig;
  db: Db;
}

@Module({})
export class AppModule {
  // O AuthModule registra um guard global: toda rota exige sessão, salvo @AllowAnonymous().
  static forRoot({ auth, authConfig, db }: AppDeps): DynamicModule {
    return {
      module: AppModule,
      imports: [AuthModule.forRoot({ auth })],
      controllers: [
        HealthController,
        MeController,
        AuthConfigController,
        WorkspacesController,
        WikiController,
      ],
      providers: [
        { provide: AUTH_CONFIG, useValue: authConfig },
        { provide: DB, useValue: db },
        WorkspaceAccess,
        WikiService,
      ],
    };
  }
}
