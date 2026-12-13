import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Logo do Tramaki: a marca (um "T" de três fios entrelaçados) e, opcionalmente, o nome.
 * `tone="light"` é para fundos de marca (jade); `default` serve nos temas claro e escuro.
 */
@Component({
  selector: 'app-logo',
  template: `
    <img
      class="mark"
      [src]="src()"
      [attr.alt]="wordmark() ? '' : 'Tramaki'"
      width="64"
      height="64"
    />
    @if (wordmark()) {
      <span class="word"><span class="tra">tra</span>maki</span>
    }
  `,
  styleUrl: './logo.css',
  host: { '[class]': '"size-" + size() + " tone-" + tone()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Logo {
  readonly size = input<'sm' | 'md' | 'lg' | 'xl'>('md');
  readonly tone = input<'default' | 'light'>('default');
  readonly wordmark = input(true);

  protected readonly src = computed(() =>
    this.tone() === 'light' ? 'brand/mark-light.svg' : 'brand/mark.svg',
  );
}
