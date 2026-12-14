import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  AppShellComponent,
  AvatarComponent,
  ButtonComponent,
  DrawerService,
  IconButtonComponent,
  IconComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { AuthService } from '../auth/auth.service';
import { Logo } from '../brand/logo';
import { ThemeSwitch } from '../brand/theme-switch';
import { PwaInstall } from '../pwa/pwa-install';
import { AppFooter } from './app-footer';
import { MenuPanel } from './menu-panel';

// Moldura das telas logadas: header com marca, usuário, tema e sair.
@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterOutlet,
    AppShellComponent,
    AvatarComponent,
    ButtonComponent,
    IconButtonComponent,
    IconComponent,
    TooltipDirective,
    Logo,
    ThemeSwitch,
    AppFooter,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly drawer = inject(DrawerService);
  protected readonly pwaInstall = inject(PwaInstall);

  constructor() {
    // Só nas telas logadas: quem ainda está no login não precisa do aviso.
    this.pwaInstall.suggest();
  }

  protected openMenu(): void {
    this.drawer.open(MenuPanel, { side: 'end', dragToClose: true });
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
