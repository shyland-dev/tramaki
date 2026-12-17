import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  AppShellComponent,
  AvatarComponent,
  BadgeComponent,
  DividerComponent,
  DrawerService,
  IconButtonComponent,
  IconComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { AdminService } from '../admin/admin.service';
import { AuthService } from '../auth/auth.service';
import { Logo } from '../brand/logo';
import { PwaInstall } from '../pwa/pwa-install';
import { AppFooter } from './app-footer';
import { MenuPanel } from './menu-panel';
import { NotificationsPanel } from '../notifications/notifications-panel';
import { NotificationsService } from '../notifications/notifications.service';
import { I18n } from '../i18n/i18n';

// Moldura das telas logadas: header com marca, notificações e menu da conta.
@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterOutlet,
    AppShellComponent,
    AvatarComponent,
    BadgeComponent,
    DividerComponent,
    IconButtonComponent,
    IconComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    TooltipDirective,
    Logo,
    AppFooter,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  protected readonly admin = inject(AdminService);
  private readonly drawer = inject(DrawerService);
  protected readonly pwaInstall = inject(PwaInstall);
  protected readonly i18n = inject(I18n);
  protected readonly notifications = inject(NotificationsService);
  protected readonly unreadLabel = computed(() => {
    const count = this.notifications.unread();
    const t = this.i18n.t().notifications;
    return count > 0 ? t.bellUnread(count) : t.bell;
  });

  constructor() {
    void this.admin.check();
    // Só nas telas logadas: quem ainda está no login não precisa do aviso.
    this.pwaInstall.suggest();
    // Notificações ao vivo enquanto a pessoa está logada (ADR 0028).
    inject(DestroyRef).onDestroy(this.notifications.listen());
  }

  protected openNotifications(): void {
    this.drawer.open(NotificationsPanel, { side: 'end', dragToClose: true });
  }

  protected openMenu(): void {
    this.drawer.open(MenuPanel, { side: 'end', dragToClose: true });
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
