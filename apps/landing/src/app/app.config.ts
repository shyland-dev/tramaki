import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideShyIcons } from '@shyland-dev/ui';
import {
  iconCheckLg,
  iconChevronDown,
  iconCircleHalf,
  iconClockHistory,
  iconGithub,
  iconLayers,
  iconList,
  iconMoon,
  iconPeople,
  iconRobot,
  iconSearch,
  iconSun,
  iconTranslate,
  iconWifiOff,
  iconXLg,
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
      iconCheckLg,
      iconChevronDown,
      iconCircleHalf,
      iconClockHistory,
      iconGithub,
      iconLayers,
      iconList,
      iconMoon,
      iconPeople,
      iconRobot,
      iconSearch,
      iconSun,
      iconTranslate,
      iconWifiOff,
      iconXLg,
    ),
  ],
};
