import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { InputComponent } from '@shyland-dev/ui';
import type { SpacePerson } from '@tramaki/shared';
import { mentionMarkdown } from '@tramaki/shared/editor';
import { I18n } from '../i18n/i18n';
import { matchPeople, mentionTargets } from './mentions';
import { SuggestionMenu } from './suggestion-menu';

/**
 * Campo de comentário em texto puro com menções: digitar `@` abre a lista de quem vê o space, e a
 * escolha entra como `@[Nome]`, o mesmo formato do Markdown das páginas (ADR 0028).
 */
@Component({
  selector: 'app-mention-input',
  imports: [InputComponent, SuggestionMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let t = i18n.t().pageExtras;
    @let list = inputId() + '-mentions';
    <textarea
      #field
      shyInput
      [id]="inputId()"
      [rows]="rows()"
      [attr.maxlength]="maxlength()"
      [placeholder]="placeholder()"
      [value]="value()"
      aria-autocomplete="list"
      [attr.aria-controls]="items().length ? list + '-list' : null"
      [attr.aria-activedescendant]="items().length ? list + '-option-' + active() : null"
      (input)="onInput()"
      (click)="detect()"
      (keydown)="onKey($event)"
      (blur)="query.set(null)"
    ></textarea>
    <app-suggestion-menu
      class="menu"
      icon="at"
      [prefix]="list"
      [open]="query() !== null && items().length > 0"
      [hint]="t.mentionPerson"
      [items]="items()"
      [query]="query()?.text ?? ''"
      [active]="active()"
      (pick)="pick($event)"
    />
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      flex-direction: column;
    }
    .menu {
      position: absolute;
      inset-block-start: 100%;
      inset-inline-start: 0;
    }
  `,
})
export class MentionInput {
  protected readonly i18n = inject(I18n);
  readonly inputId = input.required<string>();
  readonly people = input.required<SpacePerson[]>();
  readonly placeholder = input('');
  readonly rows = input(3);
  readonly maxlength = input(2000);
  readonly value = model('');

  private readonly field = viewChild.required<string, ElementRef<HTMLTextAreaElement>>('field', {
    // Sem isto a referência seria o componente da lib, não o elemento.
    read: ElementRef,
  });
  /** O que vem depois do `@` na posição do cursor; null fora de uma menção. */
  protected readonly query = signal<{ start: number; text: string } | null>(null);
  protected readonly active = signal(0);
  protected readonly items = computed(() => {
    const query = this.query();
    if (!query) return [];
    const targets = mentionTargets(
      this.people(),
      this.i18n.locale(),
      this.i18n.t().pageExtras.mentionGroups,
    );
    return matchPeople(targets, query.text).map(({ id, name, note }) => ({
      id,
      title: name,
      note,
    }));
  });

  protected onInput(): void {
    this.value.set(this.field().nativeElement.value);
    this.detect();
  }

  /** Só no começo da linha ou depois de espaço, para não abrir em emails. */
  protected detect(): void {
    const { value, selectionStart } = this.field().nativeElement;
    const match = /(?:^|\s)@([^@[\]\n]{0,40})$/.exec(value.slice(0, selectionStart));
    this.active.set(0);
    this.query.set(
      match ? { start: selectionStart - match[1]!.length - 1, text: match[1]! } : null,
    );
  }

  protected onKey(event: KeyboardEvent): void {
    const count = this.items().length;
    if (!count) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) this.active.update((active) => (active + step + count) % count);
    else if (event.key === 'Enter' || event.key === 'Tab') this.pick(this.active());
    else if (event.key === 'Escape') {
      // Fecha só a lista, não o diálogo em volta.
      event.stopPropagation();
      this.query.set(null);
    } else return;
    event.preventDefault();
  }

  protected pick(index: number): void {
    const query = this.query();
    const item = this.items()[index];
    if (!query || !item) return;
    const field = this.field().nativeElement;
    const text = `${mentionMarkdown(item.title)} `;
    field.setRangeText(text, query.start, field.selectionStart, 'end');
    field.focus();
    this.value.set(field.value);
    this.query.set(null);
  }
}
