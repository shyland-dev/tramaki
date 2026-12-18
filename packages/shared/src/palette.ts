import { z } from 'zod';

// Paleta da instalação (white-label, ADR 0044): cores-base que geram as escalas, e cada cor dos temas
// claro e escuro trocável à mão. Sem nada escolhido, valem as cores do Tramaki.

export const PALETTE_THEMES = ['dark', 'light'] as const;
export type PaletteTheme = (typeof PALETTE_THEMES)[number];

/** Cores-base: cada uma gera uma escala de tons, usada nos gradientes, no foco e no que deriva dela. */
export const PALETTE_SCALES = ['primary', 'accent', 'neutral'] as const;
export type PaletteScale = (typeof PALETTE_SCALES)[number];

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
/** Os passos de cada escala que o CSS do app usa. */
export const SCALE_STEPS: Record<PaletteScale, readonly number[]> = {
  primary: STEPS,
  accent: [200, 300, 400, 500, 700],
  neutral: [...STEPS.slice(0, 9), 850, 900, 950],
};

const SCALE_VAR: Record<PaletteScale, string> = {
  primary: '--shy-primary',
  accent: '--tramaki-accent',
  neutral: '--shy-neutral',
};

/** Cores de cada tema, em grupos para a tela. A ordem é a da tela. */
export const PALETTE_GROUPS = {
  surfaces: [
    'bg',
    'surface',
    'surface-raised',
    'surface-sunken',
    'scrim',
    'scrim-panel',
    'scrim-panel-border',
    'on-scrim',
  ],
  text: ['text', 'text-muted', 'text-subtle', 'text-disabled'],
  lines: ['border', 'border-strong', 'line', 'track', 'focus', 'neutral-soft', 'on-neutral-soft'],
  primary: ['primary', 'on-primary', 'primary-text', 'primary-soft', 'on-primary-soft'],
  accent: ['accent', 'on-accent', 'accent-text'],
  success: ['success', 'on-success', 'success-text', 'success-soft', 'on-success-soft'],
  warning: ['warning', 'on-warning', 'warning-text', 'warning-soft', 'on-warning-soft'],
  danger: ['danger', 'on-danger', 'danger-text', 'danger-soft', 'on-danger-soft'],
  info: ['info', 'on-info', 'info-text', 'info-soft', 'on-info-soft'],
} as const;
export type PaletteGroup = keyof typeof PALETTE_GROUPS;
export type PaletteToken = (typeof PALETTE_GROUPS)[PaletteGroup][number];
export const PALETTE_TOKENS = Object.values(PALETTE_GROUPS).flat() as PaletteToken[];

/** Variável CSS de cada cor. As do destaque são do Tramaki; as outras, da @shyland-dev/ui. */
export function tokenVar(token: PaletteToken): string {
  if (token === 'accent') return '--tramaki-accent';
  if (token === 'on-accent') return '--tramaki-on-accent';
  if (token === 'accent-text') return '--tramaki-accent-text';
  return `--shy-color-${token}`;
}

/**
 * Valores padrão: um passo de escala (`neutral-950`) ou uma cor fixa. Copiados dos temas da
 * @shyland-dev/ui e do @tramaki/brand; o spec do web confere que continuam iguais.
 */
const semantic = (overrides: Partial<Record<PaletteToken, string>>) =>
  ({ ...BASE, ...overrides }) as Record<PaletteToken, string>;
const BASE: Partial<Record<PaletteToken, string>> = {
  'on-scrim': '#fff',
  'border-strong': 'neutral-500',
  primary: 'primary-600',
  'on-primary': '#fff',
  accent: 'accent-400',
  'on-accent': 'neutral-950',
  success: 'success-600',
  'on-success': '#fff',
  warning: 'warning-500',
  'on-warning': 'neutral-950',
  'on-danger': '#fff',
  info: 'info-600',
  'on-info': '#fff',
};
export const PALETTE_DEFAULTS: Record<PaletteTheme, Record<PaletteToken, string>> = {
  dark: semantic({
    bg: 'neutral-950',
    surface: 'neutral-900',
    'surface-raised': 'neutral-850',
    'surface-sunken': 'neutral-950',
    scrim: 'rgb(0 0 0 / 60%)',
    'scrim-panel': 'neutral-800',
    'scrim-panel-border': 'neutral-500',
    text: 'neutral-50',
    'text-muted': 'neutral-300',
    'text-subtle': 'neutral-400',
    'text-disabled': 'neutral-600',
    border: 'neutral-800',
    line: 'neutral-700',
    track: 'neutral-800',
    focus: 'primary-400',
    'neutral-soft': 'neutral-700',
    'on-neutral-soft': 'neutral-50',
    'primary-text': 'primary-400',
    'primary-soft': 'primary-950',
    'on-primary-soft': 'primary-200',
    'accent-text': 'accent-400',
    'success-text': 'success-400',
    'success-soft': 'success-950',
    'on-success-soft': 'success-200',
    'warning-text': 'warning-400',
    'warning-soft': 'warning-950',
    'on-warning-soft': 'warning-200',
    danger: 'danger-500',
    'danger-text': 'danger-400',
    'danger-soft': 'danger-950',
    'on-danger-soft': 'danger-200',
    'info-text': 'info-400',
    'info-soft': 'info-950',
    'on-info-soft': 'info-200',
  }),
  light: semantic({
    bg: 'neutral-50',
    surface: '#fff',
    'surface-raised': '#fff',
    'surface-sunken': 'neutral-100',
    scrim: 'rgb(7 8 17 / 40%)',
    'scrim-panel': 'rgb(7 8 17 / 82%)',
    'scrim-panel-border': 'transparent',
    text: 'neutral-950',
    'text-muted': 'neutral-700',
    'text-subtle': 'neutral-600',
    'text-disabled': 'neutral-400',
    border: 'neutral-200',
    line: 'neutral-400',
    track: 'neutral-200',
    focus: 'primary-600',
    'neutral-soft': 'neutral-300',
    'on-neutral-soft': 'neutral-900',
    'primary-text': 'primary-600',
    'primary-soft': 'primary-50',
    'on-primary-soft': 'primary-800',
    'accent-text': 'accent-700',
    'success-text': 'success-700',
    'success-soft': 'success-50',
    'on-success-soft': 'success-800',
    'warning-text': 'warning-800',
    'warning-soft': 'warning-50',
    'on-warning-soft': 'warning-900',
    danger: 'danger-600',
    'danger-text': 'danger-700',
    'danger-soft': 'danger-50',
    'on-danger-soft': 'danger-800',
    'info-text': 'info-700',
    'info-soft': 'info-50',
    'on-info-soft': 'info-800',
  }),
};

/** Escalas padrão: jade, âmbar e neutros do Tramaki; as de estado vêm da @shyland-dev/ui. */
export const PRIMITIVE_DEFAULTS: Record<string, string> = Object.fromEntries(
  Object.entries({
    primary:
      '#ecfdf8 #cff8ec #a3efd9 #69dfc1 #2fc9a4 #13ab89 #0a826a #0a6a57 #0b5547 #0b463b #03271f',
    neutral:
      '#f5faf8 #e8f1ee #d3dfdb #bccac5 #97a6a1 #74837e #586661 #434f4b #27312e #121a18 #060f0d',
    success:
      '#deffe8 #b6fbcd #97e6b2 #6ccc91 #3bb270 #119254 #067240 #036035 #034a28 #00351b #001f0d',
    warning:
      '#fff7eb #ffeccd #ffd897 #f1c77e #e4b665 #d6a54b #bc8710 #93690b #704e00 #553a00 #352300',
    danger:
      '#fff1f1 #ffdfdd #febebb #fd918e #f26265 #d8303f #b30427 #98011f #770217 #58000d #360005',
    info: '#ebf7ff #cfedff #9cdaff #6ebfed #40a3d6 #1084b6 #066790 #03577a #03435e #003045 #001b2a',
  }).flatMap(([scale, values]) =>
    values.split(' ').map((value, index) => [`${scale}-${STEPS[index]}`, value]),
  ),
);
// Passos que só o neutro e o destaque têm.
PRIMITIVE_DEFAULTS['neutral-850'] = '#1c2522';
Object.assign(PRIMITIVE_DEFAULTS, {
  'accent-200': '#ffe2b0',
  'accent-300': '#ffd27a',
  'accent-400': '#ffb23e',
  'accent-500': '#f59a0b',
  'accent-700': '#a35c00',
});

const hexColor = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/, 'Use uma cor no formato #rrggbb.');
const solidColor = hexColor.refine(
  (value) => value.length === 7,
  'Use uma cor no formato #rrggbb.',
);

const themeSchema = z
  .partialRecord(z.enum(PALETTE_TOKENS as [PaletteToken, ...PaletteToken[]]), hexColor)
  .default({});

export const paletteSchema = z.object({
  scales: z.partialRecord(z.enum(PALETTE_SCALES), solidColor).default({}),
  dark: themeSchema,
  light: themeSchema,
});
export type Palette = z.infer<typeof paletteSchema>;

export const DEFAULT_PALETTE: Palette = { scales: {}, dark: {}, light: {} };

export const isDefaultPalette = (palette: Palette): boolean =>
  !Object.keys(palette.scales).length &&
  !Object.keys(palette.dark).length &&
  !Object.keys(palette.light).length;

// ---- Cor: sRGB ↔ OKLab (https://bottosson.github.io/posts/oklab/) ----

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const value = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as Rgb;
}

const toHex = (rgb: Rgb) =>
  `#${rgb
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function toOklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((c) => c >= -0.0001 && c <= 1.0001);

/** Luminosidade (OKLab) de cada passo da escala: do quase branco (50) ao quase preto (950). */
const LIGHTNESS: Record<number, number> = {
  50: 0.975,
  100: 0.945,
  200: 0.89,
  300: 0.815,
  400: 0.735,
  500: 0.65,
  600: 0.56,
  700: 0.475,
  800: 0.4,
  850: 0.34,
  900: 0.3,
  950: 0.215,
};

/**
 * Escala gerada a partir de uma cor: mesma matiz, luminosidade fixa por passo e a saturação da cor,
 * menor nas pontas. A própria cor fica no passo de luminosidade mais próxima.
 */
export function generateScale(
  seed: string,
  steps: readonly number[] = STEPS,
): Record<number, string> {
  const [L, a, b] = toOklab(parseHex(seed));
  const chroma = Math.hypot(a, b);
  const hue = Math.atan2(b, a);
  const closest = steps.reduce((best, step) =>
    Math.abs(LIGHTNESS[step]! - L) < Math.abs(LIGHTNESS[best]! - L) ? step : best,
  );
  return Object.fromEntries(
    steps.map((step) => {
      if (step === closest) return [step, seed.toLowerCase()];
      const lightness = LIGHTNESS[step]!;
      // Nas pontas a cor desbota, como nas escalas da lib.
      const taper = 1 - Math.abs(lightness - 0.6) * 1.1;
      let c = chroma * Math.max(taper, 0.15);
      let rgb = fromOklab([lightness, c * Math.cos(hue), c * Math.sin(hue)]);
      while (!inGamut(rgb) && c > 0.001) {
        c *= 0.95;
        rgb = fromOklab([lightness, c * Math.cos(hue), c * Math.sin(hue)]);
      }
      return [step, toHex(rgb.map((channel) => gamma(Math.min(Math.max(channel, 0), 1))) as Rgb)];
    }),
  );
}

// ---- Resolver e CSS ----

/** Os passos de todas as escalas com as cores-base escolhidas. */
export function paletteScales(palette: Palette): Record<string, string> {
  const values = { ...PRIMITIVE_DEFAULTS };
  for (const scale of PALETTE_SCALES) {
    const seed = palette.scales[scale];
    if (!seed) continue;
    for (const [step, value] of Object.entries(generateScale(seed, SCALE_STEPS[scale])))
      values[`${scale}-${step}`] = value;
  }
  return values;
}

/** A cor de um token num tema: a escolhida, ou a padrão com as escalas da paleta. */
export function resolveToken(
  palette: Palette,
  theme: PaletteTheme,
  token: PaletteToken,
  scales = paletteScales(palette),
): string {
  const chosen = palette[theme][token];
  if (chosen) return chosen;
  const fallback = PALETTE_DEFAULTS[theme][token];
  return scales[fallback] ?? fallback;
}

/** CSS que aplica a paleta por cima dos temas. Vazio sem nada escolhido. */
export function paletteCss(palette: Palette): string {
  if (isDefaultPalette(palette)) return '';
  const scales = paletteScales(palette);
  const root: string[] = [];
  for (const scale of PALETTE_SCALES) {
    if (!palette.scales[scale]) continue;
    for (const step of SCALE_STEPS[scale])
      root.push(`${SCALE_VAR[scale]}-${step}:${scales[`${scale}-${step}`]}`);
  }
  // O fundo das áreas de marca tem um tom fixo do jade: com outra cor principal, vem da escala dela.
  if (palette.scales.primary)
    root.push(
      `--tramaki-gradient-hero:linear-gradient(150deg,${scales['primary-950']} 0%,var(--shy-primary-700) 50%,var(--shy-primary-500) 85%,var(--tramaki-accent-500) 130%)`,
    );
  const theme = (name: PaletteTheme) =>
    Object.entries(palette[name])
      .map(([token, value]) => `${tokenVar(token as PaletteToken)}:${value}`)
      .join(';');
  // `:root:root`: vence os temas da lib e do @tramaki/brand (mesmo seletor) em qualquer ordem de
  // carga dos estilos.
  return [
    root.length ? `:root:root{${root.join(';')}}` : '',
    Object.keys(palette.dark).length
      ? `:root:root:not([data-theme='light']){${theme('dark')}}`
      : '',
    Object.keys(palette.light).length ? `:root:root[data-theme='light']{${theme('light')}}` : '',
  ].join('');
}

// ---- Contraste (WCAG 2.2) ----

function luminance(color: string): number | null {
  if (!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color)) return null;
  const [r, g, b] = parseHex(color).map(linear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number | null {
  const [a, b] = [luminance(foreground), luminance(background)];
  if (a === null || b === null) return null;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Pares de texto e fundo (4,5:1) e de controle e fundo (3:1) que a interface usa. */
const PAIRS: [PaletteToken, PaletteToken, number][] = [
  ['text', 'bg', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'surface-raised', 4.5],
  ['text-muted', 'bg', 4.5],
  ['text-muted', 'surface', 4.5],
  ['text-subtle', 'surface', 3],
  ['primary-text', 'bg', 4.5],
  ['primary-text', 'surface', 4.5],
  ['accent-text', 'surface', 4.5],
  ['on-accent', 'accent', 4.5],
  ['border-strong', 'surface', 3],
  ['focus', 'bg', 3],
  ['on-neutral-soft', 'neutral-soft', 4.5],
  ...(['primary', 'success', 'warning', 'danger', 'info'] as const).flatMap(
    (intent): [PaletteToken, PaletteToken, number][] => [
      [`on-${intent}`, intent, 4.5],
      [`on-${intent}-soft`, `${intent}-soft`, 4.5],
      ...(intent === 'primary'
        ? []
        : [[`${intent}-text`, 'surface', 4.5] as [PaletteToken, PaletteToken, number]]),
    ],
  ),
];

export interface ContrastIssue {
  theme: PaletteTheme;
  foreground: PaletteToken;
  background: PaletteToken;
  ratio: number;
  minimum: number;
}

/** Pares abaixo do mínimo, nos dois temas. */
export function paletteContrast(palette: Palette): ContrastIssue[] {
  const scales = paletteScales(palette);
  return PALETTE_THEMES.flatMap((theme) =>
    PAIRS.flatMap(([foreground, background, minimum]) => {
      const ratio = contrastRatio(
        resolveToken(palette, theme, foreground, scales),
        resolveToken(palette, theme, background, scales),
      );
      return ratio !== null && ratio < minimum
        ? [{ theme, foreground, background, ratio: Math.round(ratio * 100) / 100, minimum }]
        : [];
    }),
  );
}
