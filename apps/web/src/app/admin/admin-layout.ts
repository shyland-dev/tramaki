import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IconComponent } from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';

// /admin: administração da instalação (ADR 0030). Moldura com as seções.
@Component({
  selector: 'app-admin-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IconComponent],
  template: `
    @let t = i18n.t().admin;
    <section class="shy-container page">
      <header>
        <h1 class="shy-h2">{{ t.title }}</h1>
        <p class="muted">{{ t.intro }}</p>
      </header>
      <nav class="tabs" [attr.aria-label]="t.sections">
        <a routerLink="/admin/users" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="people" /> {{ t.tabs.users }}</a
        >
        <a routerLink="/admin/workspaces" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="journal-text" /> {{ t.tabs.workspaces }}</a
        >
        <a routerLink="/admin/integrations" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="plug" /> {{ t.tabs.integrations }}</a
        >
        <a routerLink="/admin/appearance" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="palette" /> {{ t.tabs.appearance }}</a
        >
        <a routerLink="/admin/server" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="gear" /> {{ t.tabs.server }}</a
        >
        <a routerLink="/admin/audit" routerLinkActive="active" ariaCurrentWhenActive="page"
          ><shy-icon name="clock-history" /> {{ t.tabs.audit }}</a
        >
      </nav>
      <router-outlet />
    </section>
  `,
  styleUrl: './admin-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout {
  protected readonly i18n = inject(I18n);
}
