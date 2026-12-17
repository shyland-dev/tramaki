import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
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
import { CommentLayer } from '../comments/comment-layer';
import { PageComments } from '../comments/page-comments';
import { PageReview } from '../reviews/page-review';
import { PagePublicLink } from '../public-links/page-public-link';
import { PageMarks } from '../shortcuts/page-marks';
import { DocumentView } from './document-view';
import { PageBlame } from './page-blame';
import { PageViews } from './page-views';
import { PageExport } from '../workspaces/page-export';
import { I18n } from '../i18n/i18n';
import { usePageTitle } from '../page-title';

// /w/:slug/p/:pageId/prod: a versão oficial da página, só para leitura. Muda só quando um revisor
// aprova um pedido de publicação (regra 1).
@Component({
  selector: 'app-page-production',
  imports: [
    RouterLink,
    DocumentView,
    PageBlame,
    PageComments,
    PageReview,
    PageMarks,
    PageViews,
    PageExport,
    PagePublicLink,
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
        <div class="back">
          <a
            shyButton
            size="sm"
            variant="ghost"
            intent="neutral"
            class="tramaki-compact"
            [shyTooltip]="i18n.t().editor.backHint"
            [routerLink]="['/w', current.detail()?.slug]"
            [queryParams]="{ space: item.page.spaceId }"
          >
            <shy-icon slot="start" name="arrow-left" />
            <span class="tramaki-wide-label">{{ i18n.t().editor.back }}</span>
          </a>
        </div>
        <div class="title-row">
          <h2 class="shy-h4 title">{{ item.page.title }}</h2>
          <app-page-marks [pageId]="pageId()" />
        </div>
        @if (item.revision) {
          <button
            shyButton
            type="button"
            [variant]="blaming() ? 'soft' : 'outline'"
            [intent]="blaming() ? 'primary' : 'neutral'"
            class="tramaki-compact"
            [shyTooltip]="blaming() ? i18n.t().blame.hideHint : i18n.t().blame.showHint"
            [attr.aria-pressed]="blaming()"
            (click)="blaming.set(!blaming())"
          >
            <shy-icon slot="start" name="person-lines-fill" />
            <span class="tramaki-wide-label">{{ i18n.t().blame.show }}</span>
          </button>
          @if (!current.publishedOnly()) {
            <app-page-comments
              [pageId]="pageId()"
              [spaceId]="item.page.spaceId"
              [editor]="document()?.editor() ?? null"
              [layer]="commentLayer"
              (reveal)="blaming.set(false)"
            />
          }
          @if (current.can('promotion:approve')) {
            <app-page-public-link [pageId]="pageId()" [title]="item.page.title" />
          }
          <app-page-export
            [title]="item.page.title"
            [fileName]="item.page.slug"
            [markdown]="productionMarkdown()"
          />
        }
        @if (!current.publishedOnly()) {
          <app-page-views
            class="views"
            [workspaceSlug]="current.detail()?.slug ?? ''"
            [pageId]="pageId()"
            active="production"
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
            @if (!current.publishedOnly()) {
              <app-page-review [pageId]="pageId()" [spaceId]="item.page.spaceId" />
            }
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
        @if (blaming()) {
          <app-page-blame
            [pageId]="pageId()"
            source="production"
            [pages]="pages()"
            [label]="i18n.t().production.officialOf(item.page.title)"
          />
        } @else {
          <app-document-view
            [content]="revision.content"
            [pages]="pages()"
            [spaceId]="item.page.spaceId"
            [workspaceSlug]="current.detail()?.slug ?? ''"
            [label]="i18n.t().production.officialOf(item.page.title)"
            [official]="true"
            [extensions]="extensions"
          />
        }
      } @else {
        <shy-empty-state icon="globe2" [heading]="i18n.t().production.notPublished">
          {{ i18n.t().production.notPublishedHint }}
          @if (!current.publishedOnly()) {
            <a
              slot="action"
              shyButton
              size="sm"
              variant="outline"
              [routerLink]="['/w', current.detail()?.slug, 'p', pageId()]"
              >{{ i18n.t().production.openDraft }}</a
            >
          }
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

    /* Mesma ordem do editor (#244): Voltar, título com as ações e, embaixo, as três visões da página. */
    .back,
    .views {
      flex-basis: 100%;
    }

    .title-row {
      display: flex;
      align-items: center;
      column-gap: var(--shy-space-2);
      min-inline-size: 0;
      margin-inline-end: auto;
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

    /* Cor do texto: o verde sobre este fundo ficava abaixo de 4,5:1 no tema claro (#244). */
    .official-meta strong {
      color: var(--shy-color-text);
    }

    .suggest {
      flex-shrink: 0;
    }

    /* Celular em pé, como no editor: Voltar e Exportar na primeira linha, o título embaixo. */
    @media (max-aspect-ratio: 3/5),
      (pointer: coarse) and (max-device-aspect-ratio: 3/5) and (max-aspect-ratio: 3/2) {
      .back {
        flex-basis: auto;
        margin-inline-end: auto;
      }

      .title-row {
        order: 1;
        flex-basis: 100%;
      }

      .views {
        order: 2;
      }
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
  /** Mostra quem editou cada trecho (ADR 0029). */
  protected readonly blaming = signal(false);
  protected readonly document = viewChild(DocumentView);
  protected readonly commentLayer = new CommentLayer();
  protected readonly extensions = [this.commentLayer.extension];

  constructor() {
    usePageTitle(
      () => this.view()?.page.title,
      () => this.i18n.t().workspace.tabs.published,
    );
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      this.current.changes.promotions(); // ao vivo (#162): nova versão publicada
      this.current.changes.pages();
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId));
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    // Mesma página (aviso ao vivo): troca o conteúdo sem piscar.
    if (this.view()?.page.id !== pageId) {
      this.view.set(null);
      this.blaming.set(false);
    }
    const [result, pages] = await Promise.all([
      this.wiki.production(workspaceId, pageId),
      this.linkablePages(workspaceId),
    ]);
    if (result.error !== undefined) {
      this.error.set(result.status === 404 ? this.i18n.t().production.pageMissing : result.error);
      return;
    }
    this.error.set(null);
    this.pages.set(pages);
    this.view.set(result.data);
  }

  /** Páginas que os [[links]] do texto podem abrir. Sem acesso a rascunhos, só as publicadas. */
  private async linkablePages(workspaceId: string): Promise<PageNode[]> {
    if (!this.current.publishedOnly())
      return (await this.wiki.listAllPages(workspaceId)).data ?? [];
    const published = (await this.wiki.publishedPages(workspaceId)).data ?? [];
    return published.map(({ pageId, title, slug, spaceId }, position) => ({
      id: pageId,
      title,
      slug,
      spaceId,
      parentId: null,
      position,
    }));
  }
}
