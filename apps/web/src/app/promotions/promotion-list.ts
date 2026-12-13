import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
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
import { PROMOTION_STATUS_LABELS, type PromotionRequest } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { STATUS_INTENTS, formatDate } from './promotion-format';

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
    <p class="intro">
      @if (current.can('promotion:approve')) {
        Pedidos para publicar páginas na Produção. Leia o que mudou e aprove ou recuse.
      } @else {
        Pedidos para publicar páginas na Produção. Um revisor lê o que mudou e aprova.
      }
    </p>
    <div class="filters" role="group" aria-label="Filtrar pedidos">
      @for (option of options; track option.value) {
        <button
          shyButton
          type="button"
          size="sm"
          [variant]="filter() === option.value ? 'soft' : 'ghost'"
          [intent]="filter() === option.value ? 'primary' : 'neutral'"
          class="tramaki-compact"
          [attr.aria-pressed]="filter() === option.value"
          [shyTooltip]="'Mostrar: ' + option.label"
          (click)="filter.set(option.value)"
        >
          <shy-icon slot="start" [name]="option.icon" />
          <span class="tramaki-wide-label">{{ option.label }}</span>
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
                  <shy-badge [intent]="intents[item.status]">{{ labels[item.status] }}</shy-badge>
                </span>
                <span class="meta shy-small">
                  Revisão #{{ item.revision.number }} · pedido por {{ item.requestedBy.name }}
                  @if (item.requestedBy.type === 'agent') {
                    (agente de IA)
                  }
                  · {{ date(item.createdAt) }}
                </span>
                @if (item.message) {
                  <span class="message shy-small">{{ item.message }}</span>
                }
              </a>
            </li>
          }
        </ol>
      } @else {
        <shy-empty-state icon="send-check" heading="Nenhum pedido aqui">
          @if (filter() === 'open') {
            Nada aguardando revisão. Na página, use "Enviar para produção" para pedir uma
            publicação.
          } @else {
            Nenhuma página foi enviada para a Produção ainda.
          }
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
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);

  protected readonly options: { value: Filter; label: string; icon: string }[] = [
    { value: 'open', label: 'Aguardando revisão', icon: 'hourglass-split' },
    { value: 'all', label: 'Todos os pedidos', icon: 'list-ul' },
  ];
  protected readonly labels = PROMOTION_STATUS_LABELS;
  protected readonly intents = STATUS_INTENTS;
  protected readonly filter = signal<Filter>('open');
  protected readonly items = signal<PromotionRequest[] | null>(null);

  constructor() {
    effect(() => {
      const workspaceId = this.current.detail()?.id;
      const status = this.filter();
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
