import type { Routes } from '@angular/router';
import { authGuard, guestGuard } from './auth/guards';

export const routes: Routes = [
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
        path: 'invite/:id',
        loadComponent: () => import('./workspaces/invite').then((m) => m.Invite),
        title: 'Convite · Tramaki',
      },
      {
        path: 'w/:slug',
        loadComponent: () => import('./workspaces/workspace-layout').then((m) => m.WorkspaceLayout),
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./workspaces/workspace-pages').then((m) => m.WorkspacePages),
            title: 'Workspace · Tramaki',
          },
          {
            path: 'p/:pageId',
            loadComponent: () => import('./workspaces/page-editor').then((m) => m.PageEditor),
            canDeactivate: [
              (component: import('./workspaces/page-editor').PageEditor) =>
                component.confirmLeave(),
            ],
            title: 'Página · Tramaki',
          },
          {
            path: 'activity',
            loadComponent: () =>
              import('./workspaces/workspace-activity').then((m) => m.WorkspaceActivity),
            title: 'Atividade · Tramaki',
          },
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
];
