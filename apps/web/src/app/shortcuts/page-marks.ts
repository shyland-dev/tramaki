import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  IconButtonComponent,
  IconComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { PageMarks as Marks } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';

/** Favoritar e seguir, ao lado do título (ADR 0040). Abrir a página a põe nas recentes da pessoa. */
@Component({
  selector: 'app-page-marks',
  imports: [IconButtonComponent, IconComponent, TooltipDirective],
  template: `
    @let t = i18n.t().shortcuts;
    @if (marks(); as mark) {
      <button
        shyIconButton
        type="button"
        size="sm"
        variant="ghost"
        [intent]="mark.favorite ? 'primary' : 'neutral'"
        class="tramaki-compact"
        [label]="t.favorite"
        [shyTooltip]="mark.favorite ? t.unfavoriteHint : t.favoriteHint"
        [attr.aria-pressed]="mark.favorite"
        (click)="toggle('favorite')"
      >
        <shy-icon [name]="mark.favorite ? 'star-fill' : 'star'" />
      </button>
      <button
        shyIconButton
        type="button"
        size="sm"
        variant="ghost"
        [intent]="mark.following ? 'primary' : 'neutral'"
        class="tramaki-compact"
        [label]="t.follow"
        [shyTooltip]="mark.following ? t.unfollowHint : t.followHint"
        [attr.aria-pressed]="mark.following"
        (click)="toggle('following')"
      >
        <shy-icon [name]="mark.following ? 'eye-fill' : 'eye'" />
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
      align-items: center;
      column-gap: var(--shy-space-1);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageMarks {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly current = inject(CurrentWorkspace);
  private readonly snackbar = inject(SnackbarService);

  readonly pageId = input.required<string>();
  /** Null até o server responder; sem rede os botões não aparecem. */
  protected readonly marks = signal<Marks | null>(null);

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      if (workspaceId) untracked(() => void this.open(workspaceId, pageId));
    });
  }

  private async open(workspaceId: string, pageId: string): Promise<void> {
    this.marks.set(null);
    const result = await this.wiki.pageOpened(workspaceId, pageId);
    if (this.pageId() === pageId) this.marks.set(result.data ?? null);
  }

  /** Muda na hora e desfaz se o server recusar. */
  protected async toggle(key: keyof Marks): Promise<void> {
    const workspaceId = this.current.id();
    const before = this.marks();
    const pageId = this.pageId();
    if (!workspaceId || !before) return;
    const value = !before[key];
    this.marks.set({ ...before, [key]: value });
    const result = await this.wiki.markPage(workspaceId, pageId, { [key]: value });
    if (this.pageId() !== pageId) return;
    if (result.error !== undefined) {
      this.marks.set(before);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.marks.set(result.data);
    if (key === 'following' && value)
      this.snackbar.show(this.i18n.t().shortcuts.followed, { intent: 'success' });
  }
}
