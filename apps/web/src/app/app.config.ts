import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideShyIcons } from '@shyland-dev/ui';
import {
  iconArrowRight,
  iconBoxArrowRight,
  iconGithub,
  iconGoogle,
  iconJournalText,
  iconMicrosoft,
  iconPeople,
  iconRobot,
  iconShieldCheck,
} from '@shyland-dev/ui/icons';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // Só os ícones usados no app; o catálogo completo fica fora do bundle.
    provideShyIcons(
      iconArrowRight,
      iconBoxArrowRight,
      iconGithub,
      iconGoogle,
      iconJournalText,
      iconMicrosoft,
      iconPeople,
      iconRobot,
      iconShieldCheck,
    ),
  ],
};
