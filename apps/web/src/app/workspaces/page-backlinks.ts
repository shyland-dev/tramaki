import { ChangeDetectionStrategy, Component, input, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@shyland-dev/ui';
import type { PageNode, Space } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';

/** Painel "Mencionada em": páginas que têm link para esta (backlinks). */
@Component({
  selector: 'app-page-backlinks',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="backlinks-title">
      <h3 id="backlinks-title" class="shy-h6 title">
        <shy-icon name="link-45deg" />
        {{ i18n.t().pageExtras.mentionedIn }}
        @if (pages().length) {
          <span class="count shy-small">({{ pages().length }})</span>
        }
      </h3>
      @if (pages().length) {
        <ul>
          @for (page of pages(); track page.id) {
            <li>
              <a [routerLink]="['/w', workspaceSlug(), 'p', page.id]">{{ page.title }}</a>
              <span class="space shy-small">{{ spaceName(page) }}</span>
            </li>
          }
        </ul>
      } @else {
        <p class="empty shy-small">
          {{ i18n.t().pageExtras.noBacklinksBefore }} <kbd>[[</kbd>
          {{ i18n.t().pageExtras.noBacklinksAfter }}
        </p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-block-start: var(--shy-space-6);
      padding-block-start: var(--shy-space-4);
      border-block-start-width: var(--shy-border-width);
      border-block-start-style: solid;
      border-block-start-color: var(--shy-color-border);
    }
    .title {
      display: flex;
      align-items: center;
      column-gap: var(--shy-space-2);
      margin-block-start: 0;
      margin-block-end: var(--shy-space-2);
    }
    .count,
    .space,
    .empty {
      color: var(--shy-color-text-muted);
    }
    ul {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-2);
      margin-block-start: 0;
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: var(--shy-space-3);
    }
    a {
      color: var(--shy-color-primary-text);
      font-weight: var(--shy-weight-medium);
    }
    .empty {
      margin-block-start: 0;
      margin-block-end: 0;
    }
  `,
})
export class PageBacklinks {
  protected readonly i18n = inject(I18n);
  readonly pages = input<PageNode[]>([]);
  readonly spaces = input<Space[]>([]);
  readonly workspaceSlug = input.required<string>();

  protected spaceName(page: PageNode): string {
    return this.spaces().find((space) => space.id === page.spaceId)?.name ?? '';
  }
}
