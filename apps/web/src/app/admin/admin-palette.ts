import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  model,
  OnDestroy,
  signal,
} from '@angular/core';
import {
  AlertComponent,
  ButtonComponent,
  IconComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  ThemeService,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  DEFAULT_PALETTE,
  PALETTE_GROUPS,
  PALETTE_SCALES,
  SCALE_STEPS,
  isDefaultPalette,
  paletteContrast,
  paletteScales,
  resolveToken,
  type Palette,
  type PaletteGroup,
  type PaletteScale,
  type PaletteTheme,
  type PaletteToken,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';

/** `#abc`, `#aabbcc` ou `#aabbccdd`, em minúsculas e por extenso; null se não for cor. */
export function parseHex(value: string, alpha: boolean): string | null {
  let hex = value.trim().toLowerCase();
  if (!hex.startsWith('#')) hex = `#${hex}`;
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = `#${[...hex.slice(1)].map((c) => c + c).join('')}`;
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  return alpha && /^#[0-9a-f]{8}$/.test(hex) ? hex : null;
}

/** O seletor nativo só aceita `#rrggbb`: cor com transparência ou `rgba()` mostra o mais perto. */
function pickerValue(color: string): string {
  if (/^#[0-9a-f]{6}/i.test(color)) return color.slice(0, 7).toLowerCase();
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  if (rgb)
    return `#${rgb
      .slice(1, 4)
      .map((channel) => Number(channel).toString(16).padStart(2, '0'))
      .join('')}`;
  return color === '#fff' ? '#ffffff' : '#000000';
}

/**
 * Editor da paleta (white-label, ADR 0044): cores-base que geram as escalas e cada cor dos temas
 * claro e escuro. Enquanto edita, o tema do app segue o que está sendo editado.
 */
@Component({
  selector: 'app-admin-palette',
  imports: [
    AlertComponent,
    ButtonComponent,
    IconComponent,
    SegmentedComponent,
    SegmentedItemComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().admin.palette;
    <section class="block" aria-labelledby="palette-title">
      <div class="heading">
        <h2 id="palette-title" class="shy-h4">{{ t.title }}</h2>
        @if (!isDefault()) {
          <button
            shyButton
            type="button"
            size="sm"
            variant="ghost"
            intent="neutral"
            [attr.aria-label]="t.restoreAll"
            (click)="palette.set(defaults)"
          >
            <shy-icon slot="start" name="arrow-counterclockwise" />
            <span class="tramaki-wide-label">{{ t.restoreAll }}</span>
          </button>
        }
      </div>
      <p class="muted">{{ t.intro }}</p>

      <fieldset class="group">
        <legend class="shy-h6">{{ t.seeds }}</legend>
        <p class="muted shy-small">{{ t.seedsHint }}</p>
        @for (scale of scales; track scale) {
          <div class="row">
            <input
              class="picker"
              type="color"
              [attr.aria-label]="t.scales[scale]"
              [value]="seed(scale)"
              (input)="setSeed(scale, $any($event.target).value)"
            />
            <div class="name">
              <span>{{ t.scales[scale] }}</span>
              <code class="muted shy-small">{{ seed(scale) }}</code>
            </div>
            <div class="ramp" aria-hidden="true">
              @for (step of ramp(scale); track step) {
                <span class="step" [style.background-color]="step"></span>
              }
            </div>
            @if (palette().scales[scale]) {
              <button
                shyButton
                type="button"
                size="sm"
                variant="ghost"
                intent="neutral"
                [shyTooltip]="t.restore"
                [attr.aria-label]="t.restoreOf(t.scales[scale])"
                (click)="setSeed(scale, null)"
              >
                <shy-icon name="arrow-counterclockwise" />
              </button>
            }
          </div>
        }
      </fieldset>

      <div class="theme">
        <span class="label">{{ t.theme }}</span>
        <shy-segmented
          size="sm"
          [label]="t.theme"
          [value]="theme()"
          (valueChange)="setTheme($event)"
        >
          <shy-segmented-item value="dark">{{ t.dark }}</shy-segmented-item>
          <shy-segmented-item value="light">{{ t.light }}</shy-segmented-item>
        </shy-segmented>
        <p class="muted shy-small">{{ t.themeHint }}</p>
      </div>

      @if (contrast().length) {
        <shy-alert intent="warning">
          <p>{{ t.contrast }}</p>
          <ul class="issues">
            @for (issue of contrast(); track issue.theme + issue.foreground + issue.background) {
              <li>
                {{
                  t.issue(
                    issue.theme === 'dark' ? t.dark : t.light,
                    t.tokens[issue.foreground],
                    t.tokens[issue.background],
                    format(issue.ratio),
                    format(issue.minimum)
                  )
                }}
              </li>
            }
          </ul>
        </shy-alert>
      }

      @for (group of groups; track group) {
        <fieldset class="group">
          <legend class="shy-h6">{{ t.groups[group] }}</legend>
          @for (token of tokens(group); track token) {
            @let value = resolved()[token];
            <div class="row">
              <span class="swatch" [style.background-color]="value">
                <input
                  class="picker"
                  type="color"
                  [attr.aria-label]="t.tokens[token]"
                  [value]="picker(value)"
                  (input)="setToken(token, $any($event.target).value)"
                />
              </span>
              <label class="name" [attr.for]="'hex-' + token">
                <span>{{ t.tokens[token] }}</span>
                <code class="muted shy-small">{{ token }}</code>
              </label>
              <input
                class="hex"
                autocomplete="off"
                spellcheck="false"
                [id]="'hex-' + token"
                [value]="value"
                (change)="typed(token, $any($event.target))"
                (keydown.enter)="$event.preventDefault(); typed(token, $any($event.target))"
              />
              @if (palette()[theme()][token]) {
                <button
                  shyButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  intent="neutral"
                  [shyTooltip]="t.restore"
                  [attr.aria-label]="t.restoreOf(t.tokens[token])"
                  (click)="setToken(token, null)"
                >
                  <shy-icon name="arrow-counterclockwise" />
                </button>
              }
            </div>
          }
        </fieldset>
      }
    </section>
  `,
  styleUrl: './admin-palette.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPalette implements OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly themes = inject(ThemeService);

  readonly palette = model.required<Palette>();

  protected readonly defaults = DEFAULT_PALETTE;
  protected readonly scales = PALETTE_SCALES;
  protected readonly groups = Object.keys(PALETTE_GROUPS) as PaletteGroup[];
  protected readonly theme = signal<PaletteTheme>(this.themes.resolved());

  protected readonly isDefault = computed(() => isDefaultPalette(this.palette()));
  private readonly steps = computed(() => paletteScales(this.palette()));
  protected readonly resolved = computed(() => {
    const palette = this.palette();
    const steps = this.steps();
    const theme = this.theme();
    return Object.fromEntries(
      Object.values(PALETTE_GROUPS)
        .flat()
        .map((token) => [token, resolveToken(palette, theme, token, steps)]),
    ) as Record<PaletteToken, string>;
  });
  protected readonly contrast = computed(() => paletteContrast(this.palette()));

  ngOnDestroy(): void {
    // Volta ao tema da pessoa (o ThemeService não mudou: a troca foi só no atributo).
    document.documentElement.setAttribute('data-theme', this.themes.resolved());
  }

  protected tokens(group: PaletteGroup): readonly PaletteToken[] {
    return PALETTE_GROUPS[group];
  }

  protected seed(scale: PaletteScale): string {
    const steps = this.steps();
    return this.palette().scales[scale] ?? steps[`${scale}-500`]!;
  }

  protected ramp(scale: PaletteScale): string[] {
    const steps = this.steps();
    return SCALE_STEPS[scale].map((step) => steps[`${scale}-${step}`]!);
  }

  protected picker(color: string): string {
    return pickerValue(color);
  }

  protected format(ratio: number): string {
    return ratio.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 2 });
  }

  protected setTheme(theme: PaletteTheme): void {
    this.theme.set(theme);
    // A prévia ao vivo é no app todo: ele passa para o tema em edição, sem mudar a escolha da pessoa
    // (recarregar ou sair da tela volta ao dela).
    document.documentElement.setAttribute('data-theme', theme);
  }

  protected setSeed(scale: PaletteScale, value: string | null): void {
    const hex = value === null ? null : parseHex(value, false);
    if (value !== null && !hex) return;
    this.palette.update((palette) => {
      const scales = { ...palette.scales };
      if (hex) scales[scale] = hex;
      else delete scales[scale];
      return { ...palette, scales };
    });
  }

  protected setToken(token: PaletteToken, value: string | null): void {
    const theme = this.theme();
    this.palette.update((palette) => {
      const colors = { ...palette[theme] };
      if (value) colors[token] = value;
      else delete colors[token];
      return { ...palette, [theme]: colors };
    });
  }

  protected typed(token: PaletteToken, input: HTMLInputElement): void {
    const hex = parseHex(input.value, true);
    if (hex) this.setToken(token, hex);
    // Cor inválida: o campo volta para a atual.
    else input.value = this.resolved()[token];
  }
}
