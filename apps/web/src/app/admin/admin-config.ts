import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AlertComponent, SkeletonComponent } from '@shyland-dev/ui';
import type { ConfigGroupView } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { AdminConfigForm } from './admin-config-form';
import { AdminService } from './admin.service';

/** /admin/integrations: credenciais das integrações e do email da instalação (ADR 0030). */
@Component({
  selector: 'app-admin-config',
  imports: [AlertComponent, SkeletonComponent, AdminConfigForm],
  template: `
    @let t = i18n.t().admin.config;
    <h2 class="shy-h4">{{ t.title }}</h2>
    <p class="intro">{{ t.intro }}</p>
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    }
    @if (groups(); as list) {
      <div class="groups">
        @for (group of list; track group.group) {
          <app-admin-config-form [view]="group" (changed)="replace($event)" />
        }
      </div>
    } @else if (!error()) {
      <shy-skeleton variant="rect" />
    }
  `,
  styles: `
    h2 {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-2);
    }

    .intro {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-5);
      color: var(--shy-color-text-muted);
    }

    .groups {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-5);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminConfig {
  protected readonly i18n = inject(I18n);
  protected readonly groups = signal<ConfigGroupView[] | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    void inject(AdminService)
      .config()
      .then((result) => {
        if (result.error !== undefined) this.error.set(result.error);
        else this.groups.set(result.data);
      });
  }

  protected replace(view: ConfigGroupView): void {
    this.groups.update(
      (groups) => groups?.map((item) => (item.group === view.group ? view : item)) ?? null,
    );
  }
}
