import type { Routes } from '@angular/router';

/**
 * Bundle inicial mínimo: só o Angular e o roteador. Rotas, guards, auth e a lib de UI chegam num chunk
 * lazy logo depois do bootstrap (app.lazy-routes.ts).
 */
export const routes: Routes = [
  {
    path: '',
    loadChildren: () => import('./app.lazy-routes').then((m) => m.lazyRoutes),
  },
];
