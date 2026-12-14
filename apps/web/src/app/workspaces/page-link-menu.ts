import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { IconComponent } from '@shyland-dev/ui';
import type { PageNode, Space } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';

/**
 * Lista de páginas sugeridas ao digitar `[[` no editor. O plugin de sugestão do Tiptap move este
 * elemento para perto do cursor (`mount`); o teclado (setas, Enter, Esc) é tratado no editor.
 */
@Component({
  selector: 'app-page-link-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!open()' },
  template: `
    <p class="hint shy-small" id="page-link-hint">
      {{ i18n.t().pageExtras.linkToPage }}
      @if (query()) {
        · “{{ query() }}”
      }
    </p>
    @if (items().length) {
      <ul role="listbox" aria-labelledby="page-link-hint" (mousedown)="$event.preventDefault()">
        @for (page of items(); track page.id; let i = $index) {
          <li
            role="option"
            [id]="'page-link-option-' + i"
            [attr.aria-selected]="i === active()"
            [class.active]="i === active()"
            tabindex="-1"
            (click)="pick.emit(page)"
            (keydown.enter)="pick.emit(page)"
          >
            <shy-icon name="file-earmark-text" />
            <span class="title">{{ page.title }}</span>
            <span class="space shy-small">{{ spaceName(page) }}</span>
          </li>
        }
      </ul>
    } @else {
      <p class="empty shy-small">{{ i18n.t().pageExtras.noMatches }}</p>
    }
  `,
  styles: `
    :host {
      z-index: var(--shy-z-popover);
      display: block;
      inline-size: calc(var(--shy-responsive-unit) * 130);
      max-inline-size: 90%;
      max-block-size: calc(var(--shy-responsive-unit) * 110);
      overflow-x: hidden;
      overflow-y: auto;
      padding-block-start: var(--shy-space-1);
      padding-block-end: var(--shy-space-1);
      background-color: var(--shy-color-surface-raised);
      border-width: var(--shy-border-width);
      border-style: solid;
      border-color: var(--shy-color-border);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      box-shadow: var(--shy-shadow-2);
    }
    :host([hidden]) {
      display: none;
    }
    .hint,
    .empty {
      margin-block-start: 0;
      margin-block-end: 0;
      padding-block-start: var(--shy-space-1);
      padding-block-end: var(--shy-space-1);
      padding-inline-start: var(--shy-space-3);
      padding-inline-end: var(--shy-space-3);
      color: var(--shy-color-text-muted);
    }
    ul {
      margin-block-start: 0;
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }
    li {
      display: flex;
      align-items: center;
      column-gap: var(--shy-space-3);
      min-block-size: var(--shy-size-control-md);
      padding-inline-start: var(--shy-space-3);
      padding-inline-end: var(--shy-space-3);
      cursor: pointer;
    }
    li.active,
    li:hover {
      background-color: var(--shy-color-primary-soft);
      color: var(--shy-color-on-primary-soft);
    }
    .title {
      flex-grow: 1;
      flex-shrink: 1;
      flex-basis: 0;
      min-inline-size: 0;
      overflow-x: hidden;
      overflow-y: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .space {
      flex-shrink: 0;
      color: var(--shy-color-text-muted);
    }
  `,
})
export class PageLinkMenu {
  protected readonly i18n = inject(I18n);
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly open = input(false);
  readonly items = input<PageNode[]>([]);
  readonly query = input('');
  readonly active = input(0);
  readonly spaces = input<Space[]>([]);
  readonly pick = output<PageNode>();

  protected spaceName(page: PageNode): string {
    return this.spaces().find((space) => space.id === page.spaceId)?.name ?? '';
  }
}
