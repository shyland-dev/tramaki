import { Routes } from '@angular/router';
import { EN } from './content/en';
import { PT_BR } from './content/pt-br';
import { Home } from './home/home';

// Uma rota por idioma, pré-renderizadas no build. Mantenha em sincronia com content/pages.ts.
export const routes: Routes = [
  { path: '', component: Home, data: { content: PT_BR } },
  { path: 'en', component: Home, data: { content: EN } },
  { path: '**', redirectTo: '' },
];
