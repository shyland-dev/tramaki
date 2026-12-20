import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { IconComponent } from '@shyland-dev/ui';

/** Uma linha da lista: página (com o space ao lado) ou pessoa. */
export interface SuggestionItem {
  id: string;
  title: string;
  note?: string;
}

/**
 * Lista de sugestões do editor: páginas ao digitar `[[` e pessoas ao digitar `@`. O plugin de
 * sugestão do Tiptap move este elemento para perto do cursor (`mount`); o teclado (setas, Enter, Esc) é tratado no editor.
 */
@Component({
  selector: 'app-suggestion-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!open()' },
  template: `
    <p class="hint shy-small" [id]="prefix() + '-hint'">
      {{ hint() }}
      @if (query()) {
        · “{{ query() }}”
      }
    </p>
    @if (items().length) {
      <ul
        role="listbox"
        [id]="prefix() + '-list'"
        [attr.aria-labelledby]="prefix() + '-hint'"
        (mousedown)="$event.preventDefault()"
      >
        @for (item of items(); track item.id; let i = $index) {
          <li
            role="option"
            [id]="prefix() + '-option-' + i"
            [attr.aria-selected]="i === active()"
            [class.active]="i === active()"
            tabindex="-1"
            (click)="pick.emit(i)"
            (keydown.enter)="pick.emit(i)"
          >
            <shy-icon [name]="icon()" />
            <span class="title">{{ item.title }}</span>
            @if (item.note) {
              <span class="note shy-small">{{ item.note }}</span>
            }
          </li>
        }
      </ul>
    } @else {
      <p class="empty shy-small">{{ empty() }}</p>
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
    li.active {
      background-color: var(--shy-color-primary-soft);
      color: var(--shy-color-on-primary-soft);
    }

    @media (hover: hover) {
      li:hover {
        background-color: var(--shy-color-primary-soft);
        color: var(--shy-color-on-primary-soft);
      }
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
    .note {
      flex-shrink: 0;
      color: var(--shy-color-text-muted);
    }
  `,
})
export class SuggestionMenu {
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** Começo dos ids: o editor e um campo de comentário podem ter a lista ao mesmo tempo na tela. */
  readonly prefix = input('suggestion');
  readonly open = input(false);
  readonly hint = input('');
  readonly empty = input('');
  readonly icon = input('file-earmark-text');
  readonly items = input<SuggestionItem[]>([]);
  readonly query = input('');
  readonly active = input(0);
  /** Posição do item escolhido. */
  readonly pick = output<number>();
}
