import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
} from '@shyland-dev/ui';
import type { PublishedPage } from '@tramaki/shared';
import { formatDate } from '../promotions/promotion-format';
import { ShortcutList } from '../shortcuts/shortcut-list';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { I18n } from '../i18n/i18n';

interface SpaceGroup {
  spaceId: string;
  spaceName: string;
  pages: PublishedPage[];
}

/** Compara sem acento e sem caixa: "producao" acha "Produção". */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

// Aba "Produção" (#134): só as páginas oficiais, separadas do Staging e agrupadas por space.
@Component({
  selector: 'app-workspace-production',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    ShortcutList,
  ],
  template: `
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    } @else if (pages(); as list) {
      <section class="hero" aria-labelledby="production-title">
        <shy-icon class="seal" name="patch-check-fill" />
        <div class="hero-text">
          <h2 id="production-title" class="hero-title">{{ i18n.t().production.published }}</h2>
          <p class="hero-meta shy-small">
            {{ i18n.t().production.heroMeta }}
          </p>
        </div>
        @if (list.length) {
          <p class="totals shy-small">
            <span
              ><strong>{{ list.length }}</strong>
              {{ i18n.t().production.officialPages(list.length) }}</span
            >
            @if (lastPublished(); as last) {
              <span>{{ i18n.t().production.lastPublished(date(last)) }}</span>
            }
          </p>
        }
      </section>

      <!-- Quem também vê os rascunhos tem os atalhos na aba Páginas. -->
      @if (current.publishedOnly()) {
        <app-shortcut-list />
      }

      @if (list.length) {
        <label class="shy-sr-only" for="production-search">{{
          i18n.t().production.filterLabel
        }}</label>
        <input
          shyInput
          id="production-search"
          type="search"
          [placeholder]="i18n.t().production.filterPlaceholder"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
        />

        @for (group of groups(); track group.spaceId) {
          <section
            class="space"
            [attr.aria-label]="i18n.t().production.publishedIn(group.spaceName)"
          >
            <h3 class="space-name shy-h6">
              <shy-icon name="folder2-open" />
              {{ group.spaceName }}
              <span class="count shy-small">{{ group.pages.length }}</span>
            </h3>
            <ul class="list">
              @for (item of group.pages; track item.pageId) {
                <li>
                  <a
                    class="item tramaki-touch"
                    [routerLink]="['/w', current.detail()?.slug, 'p', item.pageId, 'prod']"
                  >
                    <shy-icon class="item-icon" name="patch-check-fill" />
                    <span class="item-text">
                      <span class="item-title">{{ item.title }}</span>
                      <span class="item-meta shy-small">
                        {{ i18n.t().production.revision(item.revisionNumber) }}
                        @if (item.approvedByName) {
                          · {{ i18n.t().production.approvedBy }} {{ item.approvedByName }}
                        }
                        · {{ date(item.publishedAt) }}
                      </span>
                    </span>
                    <shy-icon class="item-go" name="arrow-right" />
                  </a>
                </li>
              }
            </ul>
          </section>
        } @empty {
          <shy-empty-state icon="search" [heading]="i18n.t().production.nothingFound">
            {{ i18n.t().production.nothingFoundHint(query()) }}
          </shy-empty-state>
        }
      } @else {
        <shy-empty-state icon="globe2" [heading]="i18n.t().production.nothingPublished">
          {{ i18n.t().production.nothingPublishedHint }}
          @if (!current.publishedOnly()) {
            <a
              slot="action"
              shyButton
              size="sm"
              variant="outline"
              [routerLink]="['/w', current.detail()?.slug, 'publish']"
              >{{ i18n.t().production.seeApprovals }}</a
            >
          }
        </shy-empty-state>
      }
    } @else {
      <shy-skeleton variant="text" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-10);
    }

    /* Faixa de destaque com o mesmo selo da versão oficial de cada página. */
    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: var(--shy-space-6);
      row-gap: var(--shy-space-3);
      padding-block-start: var(--shy-space-5);
      padding-block-end: var(--shy-space-5);
      padding-inline-start: var(--shy-space-6);
      padding-inline-end: var(--shy-space-6);
      border-block-start-width: var(--shy-border-width);
      border-block-end-width: var(--shy-border-width);
      border-inline-start-width: var(--shy-border-width);
      border-inline-end-width: var(--shy-border-width);
      border-block-start-style: solid;
      border-block-end-style: solid;
      border-inline-start-style: solid;
      border-inline-end-style: solid;
      border-block-start-color: var(--shy-color-primary);
      border-block-end-color: var(--shy-color-primary);
      border-inline-start-color: var(--shy-color-primary);
      border-inline-end-color: var(--shy-color-primary);
      border-start-start-radius: var(--shy-radius-lg);
      border-start-end-radius: var(--shy-radius-lg);
      border-end-start-radius: var(--shy-radius-lg);
      border-end-end-radius: var(--shy-radius-lg);
      background-color: color-mix(in srgb, var(--shy-color-primary) 12%, var(--shy-color-surface));
    }

    .seal {
      --shy-icon-size: calc(var(--shy-responsive-unit) * 16);

      flex-shrink: 0;
      color: var(--shy-color-primary-text);
    }

    .hero-text {
      flex-grow: 1;
      flex-shrink: 1;
      flex-basis: 0;
      min-inline-size: calc(var(--shy-responsive-unit) * 60);
    }

    .hero-title {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-3);
      font-size: var(--shy-text-2xl);
      font-weight: var(--shy-weight-bold);
      color: var(--shy-color-primary-text);
      background-image: var(--tramaki-gradient-ink);
      background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .hero-meta {
      margin-block-start: 0;
      margin-block-end: 0;
      color: var(--shy-color-text-muted);
    }

    /* Resumo menor e alinhado à direita da faixa. */
    .totals {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      row-gap: var(--shy-space-1);
      margin-block-start: 0;
      margin-block-end: 0;
      font-size: var(--shy-text-xs);
      text-align: end;
      color: var(--shy-color-text-muted);
    }

    .totals strong {
      color: var(--shy-color-primary-text);
    }

    .space {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-4);
    }

    .space-name {
      display: flex;
      align-items: center;
      column-gap: var(--tramaki-icon-gap);
      margin-block-start: 0;
      margin-block-end: 0;
    }

    .count {
      padding-inline-start: var(--shy-space-2);
      padding-inline-end: var(--shy-space-2);
      border-start-start-radius: var(--shy-radius-full);
      border-start-end-radius: var(--shy-radius-full);
      border-end-start-radius: var(--shy-radius-full);
      border-end-end-radius: var(--shy-radius-full);
      background-color: var(--shy-color-surface-raised);
      color: var(--shy-color-text-muted);
    }

    .list {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-2);
      margin-block-start: 0;
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }

    /* Cada página oficial: faixa com a borda da marca à esquerda, como a folha oficial. */
    .item {
      display: flex;
      align-items: center;
      column-gap: var(--shy-space-6);
      padding-block-start: var(--shy-space-4);
      padding-block-end: var(--shy-space-4);
      padding-inline-start: var(--shy-space-5);
      padding-inline-end: var(--shy-space-4);
      border-block-start-width: var(--shy-border-width);
      border-block-end-width: var(--shy-border-width);
      border-inline-start-width: var(--shy-border-width-strong);
      border-inline-end-width: var(--shy-border-width);
      border-block-start-style: solid;
      border-block-end-style: solid;
      border-inline-start-style: solid;
      border-inline-end-style: solid;
      border-block-start-color: var(--shy-color-border);
      border-block-end-color: var(--shy-color-border);
      border-inline-start-color: var(--shy-color-primary);
      border-inline-end-color: var(--shy-color-border);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      background-color: var(--shy-color-surface);
      color: var(--shy-color-text);
      text-decoration-line: none;
    }

    @media (hover: hover) {
      .item:hover {
        border-block-start-color: var(--shy-color-primary);
        border-block-end-color: var(--shy-color-primary);
        border-inline-end-color: var(--shy-color-primary);
      }
    }

    .item:focus-visible {
      outline-width: var(--shy-focus-ring-width);
      outline-style: solid;
      outline-color: var(--shy-color-focus);
      outline-offset: var(--shy-focus-ring-offset);
    }

    .item-icon {
      flex-shrink: 0;
      color: var(--shy-color-primary-text);
    }

    .item-text {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-1);
      flex-grow: 1;
      flex-shrink: 1;
      flex-basis: 0;
      min-inline-size: 0;
    }

    .item-title {
      font-weight: var(--shy-weight-semibold);
      overflow-wrap: anywhere;
    }

    .item-meta {
      font-size: var(--shy-text-xs);
      color: var(--shy-color-text-muted);
    }

    .item-go {
      flex-shrink: 0;
      color: var(--shy-color-text-muted);
    }

    /* Celular em pé: o resumo vai para baixo do texto, sem espremer. */
    @media (max-aspect-ratio: 3/5),
      (pointer: coarse) and (max-device-aspect-ratio: 3/5) and (max-aspect-ratio: 3/2) {
      .hero {
        padding-block-start: var(--shy-space-4);
        padding-block-end: var(--shy-space-4);
        padding-inline-start: var(--shy-space-4);
        padding-inline-end: var(--shy-space-4);
      }

      .hero {
        align-items: flex-start;
      }

      .seal {
        --shy-icon-size: calc(var(--shy-responsive-unit) * 12);
      }

      .hero-text {
        min-inline-size: 0;
      }

      .totals {
        flex-basis: 100%;
        flex-direction: row;
        flex-wrap: wrap;
        align-items: baseline;
        column-gap: var(--shy-space-4);
        text-align: start;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceProduction {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);

  protected readonly pages = signal<PublishedPage[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly query = signal('');

  /** Grupos por space, na ordem do server (space e título), já filtrados. */
  protected readonly groups = computed<SpaceGroup[]>(() => {
    const term = normalize(this.query().trim());
    const groups = new Map<string, SpaceGroup>();
    for (const item of this.pages() ?? []) {
      if (term && !normalize(`${item.title} ${item.spaceName}`).includes(term)) continue;
      const group = groups.get(item.spaceId) ?? {
        spaceId: item.spaceId,
        spaceName: item.spaceName,
        pages: [],
      };
      group.pages.push(item);
      groups.set(item.spaceId, group);
    }
    return [...groups.values()];
  });

  protected readonly lastPublished = computed(() =>
    (this.pages() ?? []).reduce<string | null>(
      (last, item) => (last && last > item.publishedAt ? last : item.publishedAt),
      null,
    ),
  );

  constructor() {
    effect(() => {
      const id = this.current.detail()?.id;
      // Recarrega quando um pedido é aprovado ou uma página muda (SSE, #162).
      this.current.changes.promotions();
      this.current.changes.pages();
      if (id) void this.load(id);
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.publishedPages(workspaceId);
    if (result.error !== undefined) this.error.set(result.error);
    else this.pages.set(result.data);
  }
}
