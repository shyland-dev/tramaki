import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { splitMentions } from '@tramaki/shared';

/** Comentário em texto puro, com as menções `@[Nome]` destacadas como `@Nome`. */
@Component({
  selector: 'app-mention-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // textContent: os espaços do comentário ficam como foram escritos.
  template: `
    @for (part of parts(); track $index) {
      <span
        [class.tramaki-mention]="part.mention"
        [textContent]="part.mention ? '@' + part.text : part.text"
      ></span>
    }
  `,
  styles: `
    .tramaki-mention {
      color: var(--shy-color-primary-text);
      font-weight: 600;
    }
  `,
})
export class MentionText {
  readonly text = input.required<string>();
  protected readonly parts = computed(() => splitMentions(this.text()));
}
