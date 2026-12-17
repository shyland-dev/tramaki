import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  AlertComponent,
  AvatarComponent,
  ButtonComponent,
  FormFieldComponent,
  InputComponent,
  SkeletonComponent,
} from '@shyland-dev/ui';
import type { AdminWorkspace } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { AdminService } from './admin.service';
import { PagedList } from './paged-list';

/** /admin/workspaces: só dados da instalação, sem link para dentro (admin global não é membro). */
@Component({
  selector: 'app-admin-workspaces',
  imports: [
    AlertComponent,
    AvatarComponent,
    ButtonComponent,
    FormFieldComponent,
    InputComponent,
    SkeletonComponent,
  ],
  template: `
    @let t = i18n.t().admin.workspaces;
    <h2 class="shy-h4">{{ t.title(list.total()) }}</h2>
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
    @if (list.items(); as workspaces) {
      <ul class="list">
        @for (workspace of workspaces; track workspace.id) {
          <li class="row">
            <shy-avatar [name]="workspace.name" aria-hidden="true" />
            <div class="who">
              <span class="name">{{ workspace.name }}</span>
              <span class="muted shy-small"
                >/w/{{ workspace.slug }} · {{ t.owners(workspace.owners.join(', ')) }}</span
              >
              <span class="muted shy-small"
                >{{ t.members(workspace.members) }} · {{ t.pages(workspace.pages) }} ·
                {{ t.since(i18n.date(workspace.createdAt)) }}</span
              >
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
export class AdminWorkspaces {
  private readonly admin = inject(AdminService);
  protected readonly i18n = inject(I18n);
  protected readonly list = new PagedList<AdminWorkspace>((q, offset) =>
    this.admin.workspaces(q, offset),
  );

  constructor() {
    void this.list.load();
  }
}
