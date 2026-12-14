import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AvatarComponent,
  ButtonComponent,
  DrawerComponent,
  IconComponent,
  ShyOverlayRef,
} from '@shyland-dev/ui';
import { AuthService } from '../auth/auth.service';
import { PwaInstall } from '../pwa/pwa-install';
import { ThemeSwitch } from '../brand/theme-switch';
import { WorkspaceService, type WorkspaceSummary } from '../workspaces/workspace.service';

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
    <shy-drawer heading="Menu" closeLabel="Fechar menu">
      @if (auth.user(); as user) {
        <div class="account">
          <shy-avatar [name]="user.name" [src]="user.image ?? undefined" />
          <span class="who">
            <span class="name">{{ user.name }}</span>
            <span class="email shy-small">{{ user.email }}</span>
          </span>
        </div>
      }

      <nav aria-label="Navegação principal">
        <a class="link" routerLink="/" (click)="close()"><shy-icon name="house-door" /> Início</a>
        <a class="link" routerLink="/settings" (click)="close()"
          ><shy-icon name="gear" /> Configurações</a
        >
        @if (workspaces().length) {
          <p class="section shy-small">Seus workspaces</p>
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
          Instalar o app
        </button>
      }

      <p class="section shy-small">Tema</p>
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
        Sair da conta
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
  protected readonly pwaInstall = inject(PwaInstall);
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
