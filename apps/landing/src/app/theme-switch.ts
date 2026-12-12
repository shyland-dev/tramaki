import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  IconComponent,
  ThemeService,
  type ShyThemeMode,
  type ShyThemeToggleLabels,
} from '@shyland-dev/ui';

const OPTIONS: { mode: ShyThemeMode; key: 'light' | 'system' | 'dark'; icon: string }[] = [
  { mode: 'light', key: 'light', icon: 'sun' },
  { mode: 'system', key: 'system', icon: 'circle-half' },
  { mode: 'dark', key: 'dark', icon: 'moon' },
];

/**
 * Escolha do tema (claro, sistema, escuro). No header da landing só o ícone aparece (a navegação ocupa o
 * espaço); o texto segue como nome acessível e no title. `labels="always"` mantém o texto (painel lateral).
 * Radiogroup com roving tabindex, como o shy-theme-toggle da lib.
 * Cópia do app-theme-switch do web com rótulos por idioma (os apps não compartilham componentes Angular).
 */
@Component({
  selector: 'app-theme-switch',
  imports: [IconComponent],
  template: `
    <div class="group" role="radiogroup" [attr.aria-label]="texts().group">
      @for (option of options(); track option.mode) {
        <button
          type="button"
          class="option"
          role="radio"
          [attr.aria-checked]="theme.mode() === option.mode"
          [tabindex]="theme.mode() === option.mode ? 0 : -1"
          [attr.title]="option.label"
          (click)="theme.setMode(option.mode)"
          (keydown)="onKeydown($event)"
        >
          <shy-icon [name]="option.icon" />
          <span class="label">{{ option.label }}</span>
        </button>
      }
    </div>
  `,
  styleUrl: './theme-switch.scss',
  host: { '[class.always]': "labels() === 'always'" },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemeSwitch {
  protected readonly theme = inject(ThemeService);
  readonly texts = input.required<ShyThemeToggleLabels>();
  readonly labels = input<'auto' | 'always'>('auto');
  protected readonly options = computed(() =>
    OPTIONS.map((option) => ({ ...option, label: this.texts()[option.key] })),
  );

  // Setas mudam a opção e o foco (padrão APG de radiogroup).
  protected onKeydown(event: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = OPTIONS.findIndex((option) => option.mode === this.theme.mode());
    const next = (index + step + OPTIONS.length) % OPTIONS.length;
    this.theme.setMode(OPTIONS[next]!.mode);
    const group = (event.currentTarget as HTMLElement).parentElement;
    group?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  }
}
