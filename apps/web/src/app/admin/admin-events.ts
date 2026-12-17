import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  AlertComponent,
  ButtonComponent,
  FormFieldComponent,
  InputComponent,
  SkeletonComponent,
} from '@shyland-dev/ui';
import type { ConfigGroup, InstanceEvent } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { AdminService } from './admin.service';
import { PagedList } from './paged-list';

/** /admin/audit: o que os admins da instalação fizeram. */
@Component({
  selector: 'app-admin-events',
  imports: [AlertComponent, ButtonComponent, FormFieldComponent, InputComponent, SkeletonComponent],
  template: `
    @let t = i18n.t().admin.events;
    <h2 class="shy-h4">{{ t.title }}</h2>
    <shy-form-field class="search" [label]="t.search">
      <input
        shyInput
        type="search"
        autocomplete="off"
        [value]="list.query()"
        (input)="list.search($any($event.target).value)"
      />
    </shy-form-field>
    @if (list.error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    }
    @if (list.items(); as events) {
      <ul class="list">
        @for (event of events; track event.id) {
          <li class="row">
            <div class="who">
              <span
                ><strong>{{ event.actor.name }}</strong> {{ describe(event) }}</span
              >
              <time class="muted shy-small" [attr.datetime]="event.createdAt">{{
                i18n.date(event.createdAt, { dateStyle: 'short', timeStyle: 'short' })
              }}</time>
            </div>
          </li>
        } @empty {
          <li class="muted">{{ t.empty }}</li>
        }
      </ul>
      @if (list.hasMore()) {
        <div class="more">
          <button
            shyButton
            type="button"
            variant="outline"
            intent="neutral"
            [loading]="list.loading()"
            (click)="list.load(true)"
          >
            {{ i18n.t().admin.loadMore }}
          </button>
        </div>
      }
    } @else if (!list.error()) {
      <shy-skeleton variant="text" />
    }
  `,
  styleUrl: './admin-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminEvents {
  private readonly admin = inject(AdminService);
  protected readonly i18n = inject(I18n);
  protected readonly list = new PagedList<InstanceEvent>((q, offset) =>
    this.admin.events(q, offset),
  );

  constructor() {
    void this.list.load();
  }

  protected describe(event: InstanceEvent): string {
    const t = this.i18n.t().admin;
    if (event.action === 'config.updated' || event.action === 'config.removed') {
      const group = t.config.groups[event.target.label as ConfigGroup]?.name ?? event.target.label;
      return t.events.actions[event.action](group);
    }
    if (event.action !== 'settings.updated')
      return t.events.actions[event.action](event.target.label);
    const value = (raw: unknown) => t.events.values[String(raw)] ?? String(raw);
    return t.events.settingChanged(
      t.events.settings[event.target.label] ?? event.target.label,
      value(event.data['from']),
      value(event.data['to']),
    );
  }
}
