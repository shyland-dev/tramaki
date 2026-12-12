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
    ],
  },
  { path: '**', redirectTo: '' },
];
