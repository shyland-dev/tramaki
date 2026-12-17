import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  CardComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  SwitchComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { PublicLinks } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { injectRevoke } from './revoke-link';

// Links públicos (ADR 0041), na aba Membros: o admin permite, bloqueia todos e revoga qualquer um.
@Component({
  selector: 'app-public-links-settings',
  imports: [
    RouterLink,
    AlertComponent,
    ButtonComponent,
    CardComponent,
    IconComponent,
    SkeletonComponent,
    SwitchComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().publicLinks;
    <shy-card class="card" [elevation]="1">
      <h2 slot="header" class="shy-h5">{{ t.title }}</h2>
      <p class="muted shy-small">{{ t.intro }}</p>
      @if (error(); as message) {
        <shy-alert intent="danger">{{ message }}</shy-alert>
      } @else if (settings(); as item) {
        <div class="allow">
          <shy-switch
            [checked]="item.enabled"
            [disabled]="busy()"
            (checkedChange)="allow($event)"
            >{{ t.allow }}</shy-switch
          >
          <p class="muted shy-small">{{ t.blocks }}</p>
        </div>
        @if (item.links.length) {
          <h3 class="shy-h6">{{ t.active }}</h3>
          <ul class="links">
            @for (link of item.links; track link.pageId) {
              <li>
                <div class="text">
                  <a [routerLink]="['/w', current.detail()?.slug, 'p', link.pageId, 'prod']">{{
                    link.title
                  }}</a>
                  <p class="muted shy-small">
                    {{ t.by(link.createdBy, i18n.date(link.createdAt)) }}
                  </p>
                </div>
                <button
                  shyButton
                  type="button"
                  size="sm"
                  variant="outline"
                  intent="danger"
                  class="tramaki-compact"
                  [shyTooltip]="t.revokeAria(link.title)"
                  [attr.aria-label]="t.revokeAria(link.title)"
                  [disabled]="busy()"
                  (click)="revoke(link)"
                >
                  <shy-icon slot="start" name="x-circle" />
                  <span class="tramaki-wide-label">{{ t.revoke }}</span>
                </button>
              </li>
            }
          </ul>
        }
      } @else {
        <shy-skeleton variant="text" />
      }
    </shy-card>
  `,
  styles: `
    .card {
      display: block;
      margin-block-start: var(--shy-space-8);
    }

    h2,
    h3,
    .muted {
      margin-block-start: 0;
      margin-block-end: 0;
    }

    .muted {
      color: var(--shy-color-text-muted);
    }

    .allow {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-1);
      margin-block-start: var(--shy-space-5);
    }

    h3 {
      margin-block-start: var(--shy-space-5);
    }

    .links {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-3);
      margin-block-start: var(--shy-space-3);
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }

    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      column-gap: var(--shy-space-3);
    }

    .text {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }

    button {
      flex-shrink: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicLinksSettings {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly askAndRevoke = injectRevoke();
  private readonly snackbar = inject(SnackbarService);

  protected readonly settings = signal<PublicLinks | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const id = this.current.id();
      this.current.changes.workspace(); // ao vivo: outro admin mudou a chave
      this.current.changes.pages(); // link criado ou revogado
      if (id) untracked(() => void this.load(id));
    });
  }

  protected async allow(enabled: boolean): Promise<void> {
    const id = this.current.id();
    if (!id) return;
    this.busy.set(true);
    const result = await this.wiki.allowPublicLinks(id, enabled);
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      // A chave já virou na tela: recarrega para ela voltar ao que está valendo.
      this.settings.set(null);
      await this.load(id);
      return;
    }
    this.settings.set(result.data);
    const t = this.i18n.t().publicLinks;
    this.snackbar.show(enabled ? t.allowed : t.blocked, { intent: 'success' });
  }

  protected async revoke({ pageId, title }: PublicLinks['links'][number]): Promise<void> {
    const id = this.current.id();
    if (!id) return;
    this.busy.set(true);
    if (await this.askAndRevoke(id, pageId, title)) await this.load(id);
    this.busy.set(false);
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.publicLinks(workspaceId);
    this.error.set(result.error ?? null);
    if (result.data) this.settings.set(result.data);
  }
}
