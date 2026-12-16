import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SkeletonComponent } from '@shyland-dev/ui';
import { ActivityFeed } from '../activity/activity-feed';
import { CurrentWorkspace } from './current-workspace';
import { I18n } from '../i18n/i18n';

// Aba "Atividade": o log de auditoria do workspace inteiro.
@Component({
  selector: 'app-workspace-activity',
  imports: [ActivityFeed, SkeletonComponent],
  template: `
    @if (current.detail(); as workspace) {
      <h2 class="shy-sr-only">{{ i18n.t().workspace.tabs.activity }}</h2>
      <p class="intro">{{ i18n.t().activity.intro }}</p>
      <app-activity-feed
        [workspaceId]="workspace.id"
        [workspaceSlug]="workspace.slug"
        [canSeeMembers]="current.can('members:manage')"
      />
    } @else {
      <shy-skeleton variant="text" />
    }
  `,
  styles: `
    .intro {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-4);
      color: var(--shy-color-text-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceActivity {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
}
