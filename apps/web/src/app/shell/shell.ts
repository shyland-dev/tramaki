import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  AppShellComponent,
  AvatarComponent,
  ButtonComponent,
  DrawerService,
  IconButtonComponent,
  IconComponent,
} from '@shyland-dev/ui';
import { AuthService } from '../auth/auth.service';
import { Logo } from '../brand/logo';
import { ThemeSwitch } from '../brand/theme-switch';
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
    Logo,
    ThemeSwitch,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly drawer = inject(DrawerService);

  protected openMenu(): void {
    this.drawer.open(MenuPanel, { side: 'end', dragToClose: true });
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
