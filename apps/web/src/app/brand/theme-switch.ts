import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import {
  IconComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  ThemeService,
  type ShyThemeMode,
  TooltipDirective,
} from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';

const OPTIONS: { mode: ShyThemeMode; icon: string }[] = [
  { mode: 'light', icon: 'sun' },
  { mode: 'system', icon: 'circle-half' },
  { mode: 'dark', icon: 'moon' },
];

/**
 * Escolha do tema (claro, sistema, escuro) com ícone e texto. No modo compacto (celular em pé) só a opção
 * marcada mostra o texto; nas outras ele segue como nome acessível. `labels="always"` mantém todos (ex.: no
 * painel lateral).
 */
@Component({
  selector: 'app-theme-switch',
  imports: [IconComponent, SegmentedComponent, SegmentedItemComponent, TooltipDirective],
  template: `
    @let t = i18n.t().theme;
    <shy-segmented
      size="sm"
      [label]="t.group"
      [value]="theme.mode()"
      (valueChange)="theme.setMode($event)"
    >
      @for (option of options; track option.mode) {
        @let label = t[option.mode];
        <shy-segmented-item [value]="option.mode" [shyTooltip]="t.tooltip(label)">
          <shy-icon [name]="option.icon" />
          <span [class.tramaki-wide-label]="labels() === 'auto'">{{ label }}</span>
        </shy-segmented-item>
      }
    </shy-segmented>
  `,
  styles: ':host { display: inline-flex; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemeSwitch {
  protected readonly theme = inject(ThemeService);
  protected readonly i18n = inject(I18n);
  protected readonly options = OPTIONS;
  readonly labels = input<'auto' | 'always'>('auto');
}
