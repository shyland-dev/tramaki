import {
  ChangeDetectionStrategy,
  Component,
  effect,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { TrashItem } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from './current-workspace';
import { WikiService } from './wiki.service';

/** /w/:slug/trash: páginas e spaces excluídos, para restaurar (ADR 0034). */
@Component({
  selector: 'app-workspace-trash',
  imports: [
    RouterLink,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().trash;
    <div>
      <a
        shyButton
        size="sm"
        variant="ghost"
        intent="neutral"
        class="tramaki-compact"
        [shyTooltip]="i18n.t().editor.backHint"
        [routerLink]="['/w', current.detail()?.slug]"
      >
        <shy-icon slot="start" name="arrow-left" />
        <span class="tramaki-wide-label">{{ i18n.t().editor.back }}</span>
      </a>
    </div>
    <div>
      <h2 #heading class="shy-h4 heading" tabindex="-1">{{ t.title }}</h2>
      <p class="muted">{{ t.intro }}</p>
    </div>
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    } @else if (items(); as list) {
      @if (list.length) {
        <ul class="items">
          @for (item of list; track item.id) {
            <li class="item">
              <shy-icon [name]="item.type === 'space' ? 'folder' : 'journal-text'" />
              <div class="about">
                <strong class="name">{{ item.label }}</strong>
                <span class="muted shy-small">{{ details(item) }}</span>
                @if (item.published) {
                  <span>
                    <shy-badge size="sm" intent="success">{{
                      t.published(item.published)
                    }}</shy-badge>
                  </span>
                }
              </div>
              <button
                shyButton
                type="button"
                size="sm"
                variant="outline"
                class="tramaki-compact"
                [attr.aria-label]="t.restoreItem(item.label)"
                [shyTooltip]="t.restoreHint"
                [disabled]="busy()"
                (click)="restore(item)"
              >
                <shy-icon slot="start" name="arrow-counterclockwise" />
                <span class="tramaki-wide-label">{{ t.restore }}</span>
              </button>
            </li>
          }
        </ul>
      } @else {
        <shy-empty-state icon="trash3" [heading]="t.empty">{{ t.emptyHint }}</shy-empty-state>
      }
    } @else {
      <shy-skeleton variant="text" />
      <shy-skeleton variant="text" />
    }
  `,
  styleUrl: './workspace-trash.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceTrash {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);

  protected readonly items = signal<TrashItem[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      this.current.changes.pages(); // SSE (#162)
      if (workspaceId) void this.load(workspaceId);
    });
  }

  /** "Space Guia · 3 páginas · excluída em 17/12 por Ana". */
  protected details(item: TrashItem): string {
    const t = this.i18n.t().trash;
    const when = this.i18n.date(item.deletedAt, { dateStyle: 'short', timeStyle: 'short' });
    return [
      item.type === 'page' ? t.inSpace(item.spaceName) : t.space,
      ...(item.type === 'space' || item.pages > 1 ? [t.pages(item.pages)] : []),
      item.deletedBy ? t.deletedBy(when, item.deletedBy) : t.deletedAt(when),
    ].join(' · ');
  }

  protected async restore(item: TrashItem): Promise<void> {
    const workspaceId = this.current.id();
    if (!workspaceId) return;
    this.busy.set(true);
    const result = await this.wiki.restore(workspaceId, item.type, item.id);
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.snackbar.show(this.i18n.t().trash.restored(item.label), { intent: 'success' });
    await this.load(workspaceId);
    // O botão clicado saiu da tela: sem isso o foco voltaria ao começo da página.
    this.heading().nativeElement.focus();
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.trash(workspaceId);
    this.error.set(result.error ?? null);
    if (result.data) this.items.set(result.data);
  }
}
