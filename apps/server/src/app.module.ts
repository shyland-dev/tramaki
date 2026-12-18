import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { Db } from '@tramaki/db';
import type { AuthConfig } from '@tramaki/shared';
import type { Auth } from './auth/auth.js';
import { AUTH_CONFIG } from './auth/auth-config.js';
import { AdminController } from './admin/admin.controller.js';
import { InstanceService } from './admin/instance.service.js';
import { ConfigService } from './admin/config.service.js';
import { InstanceConfig } from './admin/instance-config.js';
import { AdminService } from './admin/admin.service.js';
import { ADMIN_CONFIG, type AdminConfig } from './admin/instance.js';
import { InstanceAccess, InstanceAdminGuard } from './admin/instance-admin.guard.js';
import { ActivityController } from './audit/activity.controller.js';
import { AttachmentsController } from './attachments/attachments.controller.js';
import { AttachmentsService } from './attachments/attachments.service.js';
import { CommentsController } from './comments/comments.controller.js';
import { CommentsService } from './comments/comments.service.js';
import { ReviewsController } from './reviews/reviews.controller.js';
import { ReviewsService } from './reviews/reviews.service.js';
import { ShortcutsController } from './shortcuts/shortcuts.controller.js';
import { ShortcutsService } from './shortcuts/shortcuts.service.js';
import { TemplatesController } from './templates/templates.controller.js';
import { TemplatesService } from './templates/templates.service.js';
import { AuditService } from './audit/audit.service.js';
import { AuthConfigController } from './auth/auth-config.controller.js';
import { BrandingController } from './branding/branding.controller.js';
import { BrandingService } from './branding/branding.service.js';
import { SsoController } from './auth/sso.controller.js';
import { MeController } from './auth/me.controller.js';
import { DB } from './db/db.token.js';
import { IntegrationsController } from './integrations/integrations.controller.js';
import { INTEGRATION_SECRET, OAuthTokens } from './integrations/oauth-tokens.js';
import { IntegrationsService } from './integrations/integrations.service.js';
import { WorkspaceEventsController } from './events/workspace-events.controller.js';
import { GitPublishController } from './git/git-publish.controller.js';
import { GitPublishService } from './git/git-publish.service.js';
import { HealthController } from './health/health.controller.js';
import { ConnectedAppsController } from './mcp/connected-apps.controller.js';
import { ConnectedAppsService } from './mcp/connected-apps.service.js';
import { SpaceInvitationsController } from './pages/space-invitations.controller.js';
import { SpaceInvitationsService } from './pages/space-invitations.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { McpController } from './mcp/mcp.controller.js';
import { McpService } from './mcp/mcp.service.js';
import { AUTH, MCP_RATE_LIMIT } from './mcp/mcp.token.js';
import { PushController } from './push/push.controller.js';
import { PUSH_CONFIG, PushService, type PushConfig } from './push/push.service.js';
import { UpdatesController } from './updates/updates.controller.js';
import { UpdatesService } from './updates/updates.service.js';
import { UPDATE_CONFIG, type UpdateConfig } from './updates/updates.token.js';
import { PageImportController } from './pages/page-import.controller.js';
import { PageImportService } from './pages/page-import.service.js';
import { TrashController } from './pages/trash.controller.js';
import { TrashService } from './pages/trash.service.js';
import { WikiController } from './pages/wiki.controller.js';
import { WikiService } from './pages/wiki.service.js';
import { ProductionController } from './promotions/production.controller.js';
import { PromotionsController } from './promotions/promotions.controller.js';
import { PromotionsService } from './promotions/promotions.service.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { EMBEDDER } from './search/embedder.token.js';
import type { Embedder } from './search/embedder.js';
import { SemanticIndex } from './search/semantic-index.service.js';
import {
  PublicLinksController,
  SharedPageController,
} from './public-links/public-links.controller.js';
import { PublicLinksService } from './public-links/public-links.service.js';
import { RevisionsController } from './revisions/revisions.controller.js';
import { RevisionsService } from './revisions/revisions.service.js';
import { COLLAB_SECRET } from './sessions/collab-secret.js';
import { SessionsController } from './sessions/sessions.controller.js';
import { SessionsService } from './sessions/sessions.service.js';
import { WebhooksController } from './webhooks/webhooks.controller.js';
import {
  WEBHOOK_CONFIG,
  WebhooksService,
  type WebhookConfig,
} from './webhooks/webhooks.service.js';
import { RoleRestrictionsService } from './workspaces/role-restrictions.service.js';
import { WorkspaceAccess } from './workspaces/workspace-access.service.js';
import { WorkspaceIndexController } from './workspace-index/workspace-index.controller.js';
import { WorkspaceIndexService } from './workspace-index/workspace-index.service.js';
import { InvitationsController } from './workspaces/invitations.controller.js';
import { WorkspacesController } from './workspaces/workspaces.controller.js';

export interface AppDeps {
  auth: Auth;
  authConfig: AuthConfig;
  db: Db;
  /** Admins da instalação pelo ambiente (ADR 0030). */
  admins: AdminConfig;
  /** Segredo compartilhado com o collab (rotas internas). */
  collabSecret: string;
  /** Pedidos por minuto ao /mcp por agente. */
  mcpRateLimit: number;
  /** Versão instalada e aviso de release nova. */
  updates: UpdateConfig;
  /** Avisos no aparelho (ADR 0037). */
  push: PushConfig;
  /** Avisos para fora do Tramaki (ADR 0042). */
  webhooks: WebhookConfig;
  /** Integrações e email: `.env` ou /admin (ADR 0030). */
  config: InstanceConfig;
  /** Segredo que assina o `state` das integrações e deriva a chave dos refresh tokens. */
  integrationSecret: string;
  /** Modelo da busca semântica (null desligada ou sem o modelo; ADR 0027). */
  embedder: Embedder | null;
}

@Module({})
export class AppModule {
  // O AuthModule registra um guard global: toda rota exige sessão, salvo @AllowAnonymous().
  static forRoot({
    auth,
    authConfig,
    db,
    admins,
    collabSecret,
    mcpRateLimit,
    updates,
    push,
    webhooks,
    config,
    integrationSecret,
    embedder,
  }: AppDeps): DynamicModule {
    return {
      module: AppModule,
      // Documentos de revisão chegam a 1 MB e o Yjs ao finalizar sessão a 4 MB em base64
      // (MAX_DOCUMENT_BYTES, MAX_SESSION_UPDATE_CHARS); o padrão do Express é 100 kB.
      imports: [AuthModule.forRoot({ auth, bodyParser: { json: { limit: '5mb' } } })],
      controllers: [
        HealthController,
        AdminController,
        MeController,
        AuthConfigController,
        BrandingController,
        SsoController,
        WorkspacesController,
        InvitationsController,
        WikiController,
        TrashController,
        CommentsController,
        TemplatesController,
        ReviewsController,
        ShortcutsController,
        PageImportController,
        AttachmentsController,
        RevisionsController,
        ActivityController,
        WorkspaceEventsController,
        NotificationsController,
        PushController,
        SpaceInvitationsController,
        IntegrationsController,
        GitPublishController,
        WebhooksController,
        SessionsController,
        PromotionsController,
        PublicLinksController,
        SharedPageController,
        ProductionController,
        WorkspaceIndexController,
        McpController,
        ConnectedAppsController,
        UpdatesController,
        SearchController,
      ],
      providers: [
        { provide: AUTH_CONFIG, useValue: authConfig },
        { provide: DB, useValue: db },
        { provide: ADMIN_CONFIG, useValue: admins },
        InstanceAccess,
        InstanceAdminGuard,
        AdminService,
        InstanceService,
        BrandingService,
        { provide: COLLAB_SECRET, useValue: collabSecret },
        { provide: AUTH, useValue: auth },
        { provide: MCP_RATE_LIMIT, useValue: mcpRateLimit },
        { provide: UPDATE_CONFIG, useValue: updates },
        { provide: InstanceConfig, useValue: config },
        ConfigService,
        { provide: INTEGRATION_SECRET, useValue: integrationSecret },
        { provide: EMBEDDER, useValue: embedder },
        IntegrationsService,
        OAuthTokens,
        GitPublishService,
        { provide: WEBHOOK_CONFIG, useValue: webhooks },
        WebhooksService,
        UpdatesService,
        WorkspaceAccess,
        RoleRestrictionsService,
        WikiService,
        TrashService,
        CommentsService,
        TemplatesService,
        ReviewsService,
        ShortcutsService,
        PageImportService,
        AttachmentsService,
        RevisionsService,
        AuditService,
        SessionsService,
        PromotionsService,
        PublicLinksService,
        WorkspaceIndexService,
        McpService,
        ConnectedAppsService,
        SearchService,
        SemanticIndex,
        NotificationsService,
        { provide: PUSH_CONFIG, useValue: push },
        PushService,
        SpaceInvitationsService,
      ],
    };
  }
}
