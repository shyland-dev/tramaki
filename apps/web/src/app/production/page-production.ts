import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
} from '@shyland-dev/ui';
import type { PageNode, ProductionView } from '@tramaki/shared';
import { formatDate } from '../promotions/promotion-format';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { DocumentView } from './document-view';
import { PageViews } from './page-views';

// /w/:slug/p/:pageId/prod: a versão oficial da página, só para leitura. Muda só quando um revisor
// aprova um pedido de publicação (regra 1).
@Component({
  selector: 'app-page-production',
  imports: [
    RouterLink,
    DocumentView,
    PageViews,
    AlertComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
  ],
  template: `
    @if (error(); as message) {
      <shy-alert intent="danger" [urgent]="true">{{ message }}</shy-alert>
    } @else if (view(); as item) {
      <header class="header">
        <div class="heading">
          <h2 class="shy-h4 title">{{ item.page.title }}</h2>
          <p class="meta shy-small">
            <shy-icon name="globe2" />
            @if (item.revision; as revision) {
              <span>
                Versão oficial · revisão #{{ revision.number }}
                @if (item.approvedBy) {
                  · aprovada por {{ item.approvedBy.name }}
                }
                @if (item.publishedAt) {
                  em {{ date(item.publishedAt) }}
                }
              </span>
            } @else {
              <span>Ainda não publicada</span>
            }
          </p>
        </div>
        <app-page-views
          [workspaceSlug]="current.detail()?.slug ?? ''"
          [pageId]="pageId()"
          active="production"
        />
      </header>

      @if (item.revision; as revision) {
        <app-document-view
          [content]="revision.content"
          [pages]="pages()"
          [workspaceSlug]="current.detail()?.slug ?? ''"
          [label]="'Versão oficial de ' + item.page.title"
        />
      } @else {
        <shy-empty-state icon="globe2" heading="Esta página ainda não está na Produção">
          O rascunho fica no Staging até alguém pedir a publicação e um revisor aprovar.
          <a
            slot="action"
            shyButton
            size="sm"
            variant="outline"
            [routerLink]="['/w', current.detail()?.slug, 'p', pageId()]"
            >Abrir o rascunho</a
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

    .heading {
      min-inline-size: 0;
    }

    .title {
      margin-block-start: 0;
      margin-block-end: var(--shy-space-1);
      overflow-wrap: anywhere;
    }

    .meta {
      display: flex;
      align-items: baseline;
      column-gap: var(--shy-space-1);
      margin-block-start: 0;
      margin-block-end: 0;
      color: var(--shy-color-text-muted);
    }

    .meta shy-icon {
      flex-shrink: 0;
      align-self: center;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageProduction {
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();

  protected readonly view = signal<ProductionView | null>(null);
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
      this.error.set(
        result.status === 404 ? 'Esta página não existe ou foi excluída.' : result.error,
      );
      return;
    }
    this.error.set(null);
    this.pages.set(pages.data ?? []);
    this.view.set(result.data);
  }
}
