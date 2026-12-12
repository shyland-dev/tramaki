import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  AppShellComponent,
  AvatarComponent,
  ButtonComponent,
  IconComponent,
  ThemeToggleComponent,
} from '@shyland-dev/ui';
import { AuthService } from '../auth/auth.service';
import { Logo } from '../brand/logo';

// Moldura das telas logadas: header com marca, usuário, tema e sair.
@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterOutlet,
    AppShellComponent,
    AvatarComponent,
    ButtonComponent,
    IconComponent,
    Logo,
    ThemeToggleComponent,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  protected readonly themeLabels = {
    group: 'Tema',
    light: 'Claro',
    dark: 'Escuro',
    system: 'Sistema',
  };

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
