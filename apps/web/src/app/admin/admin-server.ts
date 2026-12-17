import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  AlertComponent,
  IconComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  SkeletonComponent,
  SnackbarService,
} from '@shyland-dev/ui';
import {
  formatBytes,
  type InstanceSettings,
  type InstanceSettingsUpdate,
  type InstanceStatus,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { AdminService } from './admin.service';

/** /admin/server: regras de cadastro e estado do servidor. */
@Component({
  selector: 'app-admin-server',
  imports: [
    AlertComponent,
    IconComponent,
    SegmentedComponent,
    SegmentedItemComponent,
    SkeletonComponent,
  ],
  template: `
    @let t = i18n.t().admin.server;
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    }
    <section class="block" aria-labelledby="admin-rules">
      <h2 id="admin-rules" class="shy-h4">{{ t.rules }}</h2>
      @if (settings(); as current) {
        <div class="field">
          <span class="label">{{ t.signup }}</span>
          <shy-segmented
            size="sm"
            [label]="t.signup"
            [value]="current.signup"
            (valueChange)="save({ signup: $event })"
          >
            <shy-segmented-item value="open">{{ t.signupOpen }}</shy-segmented-item>
            <shy-segmented-item value="invite">{{ t.signupInvite }}</shy-segmented-item>
          </shy-segmented>
          <p class="muted shy-small">
            {{ current.signup === 'open' ? t.signupOpenHint : t.signupInviteHint }}
          </p>
        </div>
        <div class="field">
          <span class="label">{{ t.creation }}</span>
          <shy-segmented
            size="sm"
            [label]="t.creation"
            [value]="current.workspaceCreation"
            (valueChange)="save({ workspaceCreation: $event })"
          >
            <shy-segmented-item value="everyone">{{ t.creationEveryone }}</shy-segmented-item>
            <shy-segmented-item value="admins">{{ t.creationAdmins }}</shy-segmented-item>
          </shy-segmented>
        </div>
      } @else if (!error()) {
        <shy-skeleton variant="text" />
      }
    </section>

    <section class="block" aria-labelledby="admin-status">
      <h2 id="admin-status" class="shy-h4">{{ t.status }}</h2>
      @if (status(); as info) {
        @if (info.latest; as latest) {
          <shy-alert intent="info">
            {{ t.newVersion(latest.version) }}
            <a [href]="latest.url" target="_blank" rel="noopener noreferrer">{{ t.seeRelease }}</a>
          </shy-alert>
        }
        <dl class="facts">
          @for (fact of facts(); track fact.label) {
            <div>
              <dt class="muted shy-small">{{ fact.label }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
          }
        </dl>
        <ul class="features">
          @for (feature of features(); track feature.label) {
            <li>
              <shy-icon
                [name]="feature.on ? 'check-lg' : 'dash-lg'"
                [class.on]="feature.on"
                aria-hidden="true"
              />
              {{ feature.label }}
              <span class="muted shy-small">{{ feature.on ? t.on : t.off }}</span>
            </li>
          }
        </ul>
        <div class="field">
          <h3 class="label">{{ t.backup }}</h3>
          @if (info.backup; as backup) {
            @if (backup.failure; as failure) {
              <shy-alert intent="danger">{{
                t.backupFailed(when(failure.at), failure.error)
              }}</shy-alert>
            } @else if (backup.late) {
              <shy-alert intent="warning">{{ t.backupLate }}</shy-alert>
            }
            @if (backup.last; as last) {
              <p class="muted">
                {{ t.backupLast(when(last.at), size(last.sizeBytes), last.pages) }}
              </p>
            }
          } @else {
            <p class="muted">{{ t.backupNone }}</p>
          }
        </div>
      } @else if (!error()) {
        <shy-skeleton variant="text" />
      }
    </section>
  `,
  styleUrl: './admin-server.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminServer {
  private readonly admin = inject(AdminService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly i18n = inject(I18n);

  protected readonly settings = signal<InstanceSettings | null>(null);
  protected readonly status = signal<InstanceStatus | null>(null);
  protected readonly error = signal<string | null>(null);

  protected when(iso: string): string {
    return this.i18n.date(iso, { dateStyle: 'short', timeStyle: 'short' });
  }

  protected size(bytes: number): string {
    return formatBytes(bytes, this.i18n.locale());
  }

  protected readonly facts = computed(() => {
    const info = this.status();
    if (!info) return [];
    const t = this.i18n.t().admin.server;
    const number = (value: number) => value.toLocaleString(this.i18n.locale());
    return [
      { label: t.version, value: info.version },
      {
        label: t.startedAt,
        value: this.i18n.date(info.startedAt, { dateStyle: 'short', timeStyle: 'short' }),
      },
      { label: t.memory, value: formatBytes(info.memoryBytes, this.i18n.locale()) },
      { label: t.database, value: `Postgres ${info.database.version}` },
      { label: t.databaseSize, value: formatBytes(info.database.sizeBytes, this.i18n.locale()) },
      { label: t.users, value: number(info.counts.users) },
      { label: t.workspaces, value: number(info.counts.workspaces) },
      { label: t.pages, value: number(info.counts.pages) },
      { label: t.openSessions, value: number(info.counts.openSessions) },
    ];
  });

  protected readonly features = computed(() => {
    const features = this.status()?.features;
    if (!features) return [];
    const t = this.i18n.t().admin.server;
    return [
      { label: t.email, on: features.email },
      { label: t.mcp, on: features.mcp },
      { label: t.sso, on: features.sso },
      { label: t.semantic, on: features.semanticSearch },
    ];
  });

  constructor() {
    void this.admin.settings().then((result) => {
      if (result.error !== undefined) this.error.set(result.error);
      else this.settings.set(result.data);
    });
    void this.admin.status().then((result) => {
      if (result.error !== undefined) this.error.set(result.error);
      else this.status.set(result.data);
    });
  }

  protected async save(input: InstanceSettingsUpdate): Promise<void> {
    const before = this.settings();
    if (!before) return;
    this.settings.set({ ...before, ...input });
    const result = await this.admin.updateSettings(input);
    if (result.error !== undefined) {
      this.settings.set(before);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.settings.set(result.data);
    this.snackbar.show(this.i18n.t().admin.server.saved, { intent: 'success' });
  }
}
