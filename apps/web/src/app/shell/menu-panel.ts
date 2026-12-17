import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AvatarComponent,
  ButtonComponent,
  DrawerComponent,
  IconComponent,
  ShyOverlayRef,
} from '@shyland-dev/ui';
import { AdminService } from '../admin/admin.service';
import { AuthService } from '../auth/auth.service';
import { PwaInstall } from '../pwa/pwa-install';
import { ThemeSwitch } from '../brand/theme-switch';
import { WorkspaceService, type WorkspaceSummary } from '../workspaces/workspace.service';
import { I18n } from '../i18n/i18n';

// Painel lateral do celular (aberto pelo hambúrguer): conta, navegação, tema e sair.
@Component({
  selector: 'app-menu-panel',
  imports: [
    RouterLink,
    AvatarComponent,
    ButtonComponent,
    DrawerComponent,
    IconComponent,
    ThemeSwitch,
  ],
  template: `
    @let t = i18n.t().shell;
    <shy-drawer [heading]="t.menu" [closeLabel]="t.closeMenu">
      @if (auth.user(); as user) {
        <div class="account">
          <shy-avatar [name]="user.name" [src]="user.image ?? undefined" />
          <span class="who">
            <span class="name">{{ user.name }}</span>
            <span class="email shy-small">{{ user.email }}</span>
          </span>
        </div>
      }

      <nav [attr.aria-label]="t.mainNav">
        <a class="link" routerLink="/" (click)="close()"
          ><shy-icon name="house-door" /> {{ t.navHome }}</a
        >
        <a class="link" routerLink="/settings" (click)="close()"
          ><shy-icon name="gear" /> {{ t.navSettings }}</a
        >
        @if (admin.isAdmin()) {
          <a class="link" routerLink="/admin" (click)="close()"
            ><shy-icon name="shield-lock" /> {{ t.navAdmin }}</a
          >
        }
        @if (workspaces().length) {
          <p class="section shy-small">{{ t.yourWorkspaces }}</p>
          @for (workspace of workspaces(); track workspace.id) {
            <a class="link" [routerLink]="['/w', workspace.slug]" (click)="close()">
              <span class="monogram" aria-hidden="true">{{
                workspace.name.charAt(0).toUpperCase()
              }}</span>
              {{ workspace.name }}
            </a>
          }
        }
      </nav>

      @if (pwaInstall.mode()) {
        <button
          shyButton
          type="button"
          variant="soft"
          class="install"
          [block]="true"
          (click)="install()"
        >
          <shy-icon slot="start" name="download" />
          {{ t.installTheApp }}
        </button>
      }

      <p class="section shy-small">{{ t.theme }}</p>
      <app-theme-switch labels="always" />

      <button
        slot="footer"
        shyButton
        type="button"
        variant="outline"
        intent="danger"
        [block]="true"
        (click)="signOut()"
      >
        <shy-icon slot="start" name="box-arrow-right" />
        {{ i18n.t().common.signOut }}
      </button>
    </shy-drawer>
  `,
  styleUrl: './menu-panel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MenuPanel {
  private readonly ref = inject(ShyOverlayRef);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  protected readonly admin = inject(AdminService);
  protected readonly pwaInstall = inject(PwaInstall);
  protected readonly i18n = inject(I18n);
  protected readonly workspaces = signal<WorkspaceSummary[]>([]);

  constructor() {
    void inject(WorkspaceService)
      .list()
      .then((result) => this.workspaces.set(result.data ?? []));
  }

  protected async install(): Promise<void> {
    await this.ref.close();
    await this.pwaInstall.install();
  }

  protected close(): void {
    void this.ref.close();
  }

  protected async signOut(): Promise<void> {
    await this.ref.close();
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
