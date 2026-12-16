import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  IconComponent,
  SegmentedComponent,
  SegmentedItemComponent,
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
 * Cópia do app-theme-switch do web com rótulos por idioma (os apps não compartilham componentes Angular).
 */
@Component({
  selector: 'app-theme-switch',
  imports: [IconComponent, SegmentedComponent, SegmentedItemComponent],
  template: `
    <shy-segmented
      size="sm"
      [label]="texts().group"
      [value]="theme.mode()"
      (valueChange)="theme.setMode($event)"
    >
      @for (option of options(); track option.mode) {
        <shy-segmented-item [value]="option.mode" [attr.title]="option.label">
          <shy-icon [name]="option.icon" />
          <span class="label">{{ option.label }}</span>
        </shy-segmented-item>
      }
    </shy-segmented>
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
}
