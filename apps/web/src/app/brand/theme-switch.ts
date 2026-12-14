import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { IconComponent, ThemeService, type ShyThemeMode, TooltipDirective } from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';

const OPTIONS: { mode: ShyThemeMode; icon: string }[] = [
  { mode: 'light', icon: 'sun' },
  { mode: 'system', icon: 'circle-half' },
  { mode: 'dark', icon: 'moon' },
];

/**
 * Escolha do tema (claro, sistema, escuro) com ícone e texto. No modo compacto (celular em pé) só o ícone
 * aparece; o texto segue como nome acessível. `labels="always"` mantém o texto (ex.: no painel lateral).
 * Radiogroup com roving tabindex, como o shy-theme-toggle da lib.
 */
@Component({
  selector: 'app-theme-switch',
  imports: [IconComponent, TooltipDirective],
  template: `
    @let t = i18n.t().theme;
    <div class="group" role="radiogroup" [attr.aria-label]="t.group">
      @for (option of options; track option.mode) {
        @let label = t[option.mode];
        <button
          type="button"
          class="option"
          role="radio"
          [attr.aria-checked]="theme.mode() === option.mode"
          [tabindex]="theme.mode() === option.mode ? 0 : -1"
          [shyTooltip]="t.tooltip(label)"
          (click)="theme.setMode(option.mode)"
          (keydown)="onKeydown($event)"
        >
          <shy-icon [name]="option.icon" />
          <span [class.tramaki-wide-label]="labels() === 'auto'">{{ label }}</span>
        </button>
      }
    </div>
  `,
  styleUrl: './theme-switch.css',
  host: { '[class.always]': "labels() === 'always'" },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemeSwitch {
  protected readonly theme = inject(ThemeService);
  protected readonly i18n = inject(I18n);
  protected readonly options = OPTIONS;
  readonly labels = input<'auto' | 'always'>('auto');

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
