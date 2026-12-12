import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideShyIcons } from '@shyland-dev/ui';
import {
  iconArrowRight,
  iconBoxArrowRight,
  iconCheckLg,
  iconCircleHalf,
  iconClipboard,
  iconFileEarmarkPlus,
  iconFolderPlus,
  iconGithub,
  iconGoogle,
  iconHouseDoor,
  iconJournalText,
  iconList,
  iconMicrosoft,
  iconMoon,
  iconPeople,
  iconPersonX,
  iconPlusLg,
  iconRobot,
  iconSend,
  iconShieldCheck,
  iconSun,
  iconTrash3,
  iconXLg,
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
      iconCheckLg,
      iconCircleHalf,
      iconClipboard,
      iconFileEarmarkPlus,
      iconFolderPlus,
      iconGithub,
      iconGoogle,
      iconHouseDoor,
      iconJournalText,
      iconList,
      iconMicrosoft,
      iconMoon,
      iconPeople,
      iconPersonX,
      iconPlusLg,
      iconRobot,
      iconSend,
      iconShieldCheck,
      iconSun,
      iconTrash3,
      iconXLg,
    ),
  ],
};
