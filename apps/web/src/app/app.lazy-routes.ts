import type { Routes } from '@angular/router';
import { IconRegistry, provideShyIcons } from '@shyland-dev/ui';
import { adminGuard } from './admin/admin.service';
import { APP_ICONS } from './app.icons';
import { authGuard, guestGuard } from './auth/guards';

/**
 * Todas as telas, carregadas depois do bootstrap (ver app.routes.ts). A lib de UI e os ícones ficam
 * aqui, fora do bundle inicial. O IconRegistry é fornecido nesta rota porque o da raiz lê os ícones
 * registrados só no injector raiz.
 */
export const lazyRoutes: Routes = [
  {
    path: '',
    providers: [IconRegistry, provideShyIcons(...APP_ICONS)],
    children: [
      {
        path: 'login',
        canActivate: [guestGuard],
        loadComponent: () => import('./auth/login').then((m) => m.Login),
        title: 'Entrar · Tramaki',
      },
      {
        path: 'signup',
        canActivate: [guestGuard],
        loadComponent: () => import('./auth/signup').then((m) => m.Signup),
        title: 'Criar conta · Tramaki',
      },
      {
        // Consentimento do OAuth de agentes MCP: o server manda para cá com a query assinada.
        path: 'consent',
        canActivate: [authGuard],
        loadComponent: () => import('./auth/consent').then((m) => m.Consent),
        title: 'Conectar agente · Tramaki',
      },
      {
        // Pública: quem ainda não tem conta vê o convite e é levado ao cadastro.
        path: 'invite/:id',
        loadComponent: () => import('./workspaces/invite').then((m) => m.Invite),
        title: 'Convite · Tramaki',
      },
      {
        // Página publicada aberta por um link público, sem conta (ADR 0041).
        path: 's/:token',
        loadComponent: () => import('./public-links/shared-page').then((m) => m.SharedPageView),
        title: 'Página compartilhada · Tramaki',
      },
      {
        path: 'offline',
        loadComponent: () => import('./pwa/offline').then((m) => m.Offline),
        title: 'Sem conexão · Tramaki',
      },
      {
        path: '',
        canActivate: [authGuard],
        loadComponent: () => import('./shell/shell').then((m) => m.Shell),
        children: [
          {
            path: '',
            loadComponent: () => import('./home/home').then((m) => m.Home),
            title: 'Tramaki',
          },
          {
            path: 'settings',
            loadComponent: () => import('./settings/settings').then((m) => m.Settings),
            title: 'Configurações · Tramaki',
          },
          {
            // Administração da instalação (ADR 0030): só para admins globais.
            path: 'admin',
            canActivate: [adminGuard],
            loadComponent: () => import('./admin/admin-layout').then((m) => m.AdminLayout),
            title: 'Administração · Tramaki',
            children: [
              { path: '', pathMatch: 'full', redirectTo: 'users' },
              {
                path: 'users',
                loadComponent: () => import('./admin/admin-users').then((m) => m.AdminUsers),
              },
              {
                path: 'workspaces',
                loadComponent: () =>
                  import('./admin/admin-workspaces').then((m) => m.AdminWorkspaces),
              },
              {
                path: 'integrations',
                loadComponent: () => import('./admin/admin-config').then((m) => m.AdminConfig),
              },
              {
                path: 'appearance',
                loadComponent: () => import('./admin/admin-branding').then((m) => m.AdminBranding),
              },
              {
                path: 'server',
                loadComponent: () => import('./admin/admin-server').then((m) => m.AdminServer),
              },
              {
                path: 'audit',
                loadComponent: () => import('./admin/admin-events').then((m) => m.AdminEvents),
              },
            ],
          },
          {
            path: 'w/:slug',
            loadComponent: () =>
              import('./workspaces/workspace-layout').then((m) => m.WorkspaceLayout),
            children: [
              {
                path: '',
                loadComponent: () =>
                  import('./workspaces/workspace-pages').then((m) => m.WorkspacePages),
                title: 'Páginas · Tramaki',
              },
              {
                path: 'trash',
                loadComponent: () =>
                  import('./workspaces/workspace-trash').then((m) => m.WorkspaceTrash),
                title: 'Lixeira · Tramaki',
              },
              {
                path: 'p/:pageId',
                loadComponent: () => import('./workspaces/page-editor').then((m) => m.PageEditor),
                canDeactivate: [
                  // Sem componente: a tela já saiu porque o papel deixou de ver rascunhos (ADR 0031).
                  (component: import('./workspaces/page-editor').PageEditor | null) =>
                    component?.confirmLeave() ?? true,
                ],
                title: 'Página · Tramaki',
              },
              {
                path: 'production',
                loadComponent: () =>
                  import('./production/workspace-production').then((m) => m.WorkspaceProduction),
                title: 'Publicado · Tramaki',
              },
              {
                path: 'p/:pageId/prod',
                loadComponent: () =>
                  import('./production/page-production').then((m) => m.PageProduction),
                title: 'Publicado · Tramaki',
              },
              {
                path: 'p/:pageId/history',
                loadComponent: () => import('./production/page-history').then((m) => m.PageHistory),
                title: 'Histórico · Tramaki',
              },
              {
                path: 'search',
                loadComponent: () =>
                  import('./search/workspace-search').then((m) => m.WorkspaceSearch),
                title: 'Busca · Tramaki',
              },
              {
                path: 'map',
                loadComponent: () => import('./map/workspace-map').then((m) => m.WorkspaceMap),
                title: 'Mapa · Tramaki',
              },
              {
                path: 'activity',
                loadComponent: () =>
                  import('./workspaces/workspace-activity').then((m) => m.WorkspaceActivity),
                title: 'Atividade · Tramaki',
              },
              {
                path: 'publish',
                loadComponent: () =>
                  import('./promotions/promotion-list').then((m) => m.PromotionList),
                title: 'Aprovações · Tramaki',
              },
              {
                path: 'publish/:promotionId',
                loadComponent: () =>
                  import('./promotions/promotion-detail').then((m) => m.PromotionDetail),
                title: 'Pedido de aprovação · Tramaki',
              },
              {
                // Integrações e agentes de IA (ADR 0019); /agents continua valendo.
                path: 'integrations',
                loadComponent: () =>
                  import('./integrations/workspace-integrations').then(
                    (m) => m.WorkspaceIntegrations,
                  ),
                title: 'Integrações · Tramaki',
              },
              { path: 'agents', redirectTo: 'integrations' },
              {
                path: 'members',
                loadComponent: () => import('./workspaces/members').then((m) => m.Members),
                title: 'Membros · Tramaki',
              },
            ],
          },
        ],
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
