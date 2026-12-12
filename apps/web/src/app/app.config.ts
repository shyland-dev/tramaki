import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideShyIcons } from '@shyland-dev/ui';
import {
  iconBoxArrowRight,
  iconGithub,
  iconGoogle,
  iconJournalText,
  iconMicrosoft,
} from '@shyland-dev/ui/icons';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // Só os ícones usados no app; o catálogo completo fica fora do bundle.
    provideShyIcons(iconBoxArrowRight, iconGithub, iconGoogle, iconMicrosoft, iconJournalText),
  ],
};
