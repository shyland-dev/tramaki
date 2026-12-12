import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideShyIcons } from '@shyland-dev/ui';
import {
  iconCheckLg,
  iconChevronDown,
  iconClockHistory,
  iconGithub,
  iconLayers,
  iconPeople,
  iconRobot,
  iconSearch,
  iconWifiOff,
} from '@shyland-dev/ui/icons';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
    ),
    provideClientHydration(withEventReplay()),
    // Só os ícones usados entram no bundle; sem isso o catálogo inteiro (2,4 MB) seria baixado.
    provideShyIcons(
      iconPeople,
      iconLayers,
      iconRobot,
      iconClockHistory,
      iconSearch,
      iconWifiOff,
      iconCheckLg,
      iconGithub,
      iconChevronDown,
    ),
  ],
};
