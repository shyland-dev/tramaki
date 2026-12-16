import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  BadgeComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import { PROMOTION_STATUS_LABELS_BY_LOCALE, type PromotionRequest } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { STATUS_INTENTS, formatDate } from './promotion-format';
import { I18n } from '../i18n/i18n';

type Filter = 'open' | 'all';

// Aba "Publicações": os pedidos para levar páginas do Staging para a Produção (a fila do revisor).
@Component({
  selector: 'app-promotion-list',
  imports: [
    RouterLink,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().approvals;
    <h2 class="shy-sr-only">{{ i18n.t().workspace.tabs.approvals }}</h2>
    <p class="intro">
      {{ current.can('promotion:approve') ? t.introReviewer : t.introOther }}
    </p>
    <div class="filters" role="group" [attr.aria-label]="t.filter">
      @for (option of options; track option.value) {
        <button
          shyButton
          type="button"
          size="sm"
          [variant]="filter() === option.value ? 'soft' : 'ghost'"
          [intent]="filter() === option.value ? 'primary' : 'neutral'"
          class="tramaki-compact"
          [attr.aria-pressed]="filter() === option.value"
          [shyTooltip]="t.show(t[option.value])"
          (click)="filter.set(option.value)"
        >
          <shy-icon slot="start" [name]="option.icon" />
          <span class="tramaki-wide-label">{{ t[option.value] }}</span>
        </button>
      }
    </div>

    @if (items(); as list) {
      @if (list.length) {
        <ol class="requests">
          @for (item of list; track item.id) {
            <li>
              <a class="request" [routerLink]="['/w', current.detail()?.slug, 'publish', item.id]">
                <span class="title-row">
                  <strong class="page">{{ item.pageTitle }}</strong>
                  <shy-badge [intent]="intents[item.status]">{{ labels()[item.status] }}</shy-badge>
                </span>
                <span class="meta shy-small">
                  {{
                    t.requestMeta(
                      item.revision.number,
                      item.requestedBy.name,
                      item.requestedBy.type === 'agent',
                      date(item.createdAt)
                    )
                  }}
                </span>
                @if (item.message) {
                  <span class="message shy-small">{{ item.message }}</span>
                }
              </a>
            </li>
          }
        </ol>
      } @else {
        <shy-empty-state icon="send-check" [heading]="t.empty">
          {{ filter() === 'open' ? t.emptyOpen : t.emptyAll }}
        </shy-empty-state>
      }
    } @else {
      <shy-skeleton variant="text" />
      <shy-skeleton variant="text" />
    }
  `,
  styleUrl: './promotion-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PromotionList {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);

  /** O nome de cada filtro vem do dicionário (`approvals.open` e `approvals.all`). */
  protected readonly options: { value: Filter; icon: string }[] = [
    { value: 'open', icon: 'hourglass-split' },
    { value: 'all', icon: 'list-ul' },
  ];
  protected readonly labels = computed(() => PROMOTION_STATUS_LABELS_BY_LOCALE[this.i18n.locale()]);
  protected readonly intents = STATUS_INTENTS;
  protected readonly filter = signal<Filter>('open');
  protected readonly items = signal<PromotionRequest[] | null>(null);

  constructor() {
    effect(() => {
      const workspaceId = this.current.detail()?.id;
      const status = this.filter();
      this.current.changes.promotions(); // SSE (#162)
      if (workspaceId) void this.load(workspaceId, status);
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  private async load(workspaceId: string, status: Filter): Promise<void> {
    this.items.set(null);
    const result = await this.wiki.promotions(workspaceId, { status });
    if (result.error !== undefined) {
      this.items.set([]);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.items.set(result.data);
  }
}
