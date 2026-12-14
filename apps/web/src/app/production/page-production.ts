import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { PageNode, ProductionView } from '@tramaki/shared';
import { formatDate } from '../promotions/promotion-format';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { DocumentView } from './document-view';
import { PageViews } from './page-views';
import { PageExport } from '../workspaces/page-export';
import { I18n } from '../i18n/i18n';

// /w/:slug/p/:pageId/prod: a versão oficial da página, só para leitura. Muda só quando um revisor
// aprova um pedido de publicação (regra 1).
@Component({
  selector: 'app-page-production',
  imports: [
    RouterLink,
    DocumentView,
    PageViews,
    PageExport,
    AlertComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  template: `
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    } @else if (view(); as item) {
      <header class="header">
        <h2 class="shy-h4 title">{{ item.page.title }}</h2>
        <app-page-views
          [workspaceSlug]="current.detail()?.slug ?? ''"
          [pageId]="pageId()"
          active="production"
        />
        @if (item.revision) {
          <app-page-export
            [title]="item.page.title"
            [fileName]="item.page.slug"
            [markdown]="productionMarkdown()"
          />
        }
      </header>

      @if (item.revision; as revision) {
        <section class="official" [attr.aria-label]="i18n.t().production.official">
          <shy-icon class="seal" name="patch-check-fill" />
          <div class="official-text">
            <p class="official-title">{{ i18n.t().production.official }}</p>
            <p class="official-meta shy-small">
              {{ i18n.t().production.revision(revision.number) }}
              @if (item.approvedBy) {
                · {{ i18n.t().production.approvedBy }} <strong>{{ item.approvedBy.name }}</strong>
              }
              @if (item.publishedAt) {
                {{ i18n.t().production.publishedOn(date(item.publishedAt)) }}
              }
            </p>
          </div>
          @if (current.can('staging:write')) {
            <a
              shyButton
              variant="soft"
              class="tramaki-compact suggest"
              [shyTooltip]="i18n.t().production.suggestEditHint"
              [routerLink]="['/w', current.detail()?.slug, 'p', pageId()]"
            >
              <shy-icon slot="start" name="pencil-square" />
              <span class="tramaki-wide-label">{{ i18n.t().production.suggestEdit }}</span>
            </a>
          }
        </section>
        <app-document-view
          [content]="revision.content"
          [pages]="pages()"
          [workspaceSlug]="current.detail()?.slug ?? ''"
          [label]="i18n.t().production.officialOf(item.page.title)"
          [official]="true"
        />
      } @else {
        <shy-empty-state icon="globe2" [heading]="i18n.t().production.notPublished">
          {{ i18n.t().production.notPublishedHint }}
          <a
            slot="action"
            shyButton
            size="sm"
            variant="outline"
            [routerLink]="['/w', current.detail()?.slug, 'p', pageId()]"
            >{{ i18n.t().production.openDraft }}</a
          >
        </shy-empty-state>
      }
    } @else {
      <shy-skeleton variant="text" />
      <shy-skeleton variant="text" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-4);
    }

    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      column-gap: var(--shy-space-4);
      row-gap: var(--shy-space-3);
    }

    .title {
      min-inline-size: 0;
      margin-block-start: 0;
      margin-block-end: 0;
      overflow-wrap: anywhere;
    }

    /* Selo da versão oficial: faixa com o fio da marca, deixa claro que é o texto final. */
    .official {
      display: flex;
      align-items: center;
      column-gap: var(--shy-space-4);
      padding-block-start: var(--shy-space-4);
      padding-block-end: var(--shy-space-4);
      padding-inline-start: var(--shy-space-5);
      padding-inline-end: var(--shy-space-5);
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
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      background-color: color-mix(in srgb, var(--shy-color-primary) 12%, var(--shy-color-surface));
    }

    .seal {
      --shy-icon-size: calc(var(--shy-responsive-unit) * 16);

      flex-shrink: 0;
      color: var(--shy-color-primary-text);
    }

    .official-text {
      flex-grow: 1;
      flex-shrink: 1;
      flex-basis: 0;
      min-inline-size: 0;
    }

    .official-title {
      margin-block-start: 0;
      margin-block-end: 0;
      font-size: var(--shy-text-lg);
      font-weight: var(--shy-weight-bold);
      color: var(--shy-color-primary-text);
      background-image: var(--tramaki-gradient-ink);
      background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .official-meta {
      margin-block-start: var(--shy-space-1);
      margin-block-end: 0;
      color: var(--shy-color-text-muted);
    }

    .official-meta strong {
      color: var(--shy-color-primary-text);
    }

    .suggest {
      flex-shrink: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageProduction {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();

  protected readonly view = signal<ProductionView | null>(null);
  /** Markdown da versão oficial (exportar .md, #128). */
  protected readonly productionMarkdown = computed(() => {
    const markdown = this.view()?.revision?.contentMd ?? '';
    return () => markdown;
  });
  protected readonly pages = signal<PageNode[]>([]);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const workspaceId = this.current.detail()?.id;
      const pageId = this.pageId();
      if (workspaceId) void this.load(workspaceId, pageId);
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    this.view.set(null);
    const [result, pages] = await Promise.all([
      this.wiki.production(workspaceId, pageId),
      this.wiki.listAllPages(workspaceId),
    ]);
    if (result.error !== undefined) {
      this.error.set(result.status === 404 ? this.i18n.t().production.pageMissing : result.error);
      return;
    }
    this.error.set(null);
    this.pages.set(pages.data ?? []);
    this.view.set(result.data);
  }
}
