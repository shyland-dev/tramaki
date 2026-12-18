import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PALETTE_DEFAULTS,
  PALETTE_TOKENS,
  PRIMITIVE_DEFAULTS,
  contrastRatio,
  generateScale,
  paletteContrast,
  paletteCss,
  paletteSchema,
  resolveToken,
  tokenVar,
} from './palette.ts';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const TOKENS = file('../../../apps/web/node_modules/@shyland-dev/ui/styles/tokens/');
const BRAND = file('../../brand/theme.css');

/** Declarações `--nome: valor` de um bloco CSS. */
function declarations(css: string): Record<string, string> {
  return Object.fromEntries(
    [...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()]),
  );
}

/** `var(--shy-neutral-950)` → `neutral-950`; o resto como está. */
const asRef = (value: string) =>
  value.replace(
    /^var\(--(?:shy|tramaki)-((?:primary|neutral|success|warning|danger|info|accent)-\d+)\)$/,
    '$1',
  );

describe.skipIf(!existsSync(TOKENS))(
  'paleta: padrões iguais aos da lib e do @tramaki/brand',
  () => {
    const brand = readFileSync(BRAND, 'utf8');
    const [brandRoot, brandLight] = brand.split(":root[data-theme='light']");
    const themes = {
      dark: {
        ...declarations(readFileSync(`${TOKENS}semantic-dark.css`, 'utf8')),
        ...declarations(brandRoot!),
      },
      light: {
        ...declarations(readFileSync(`${TOKENS}semantic-light.css`, 'utf8')),
        ...declarations(brandRoot!),
        ...declarations(brandLight!.split('}')[0]!),
      },
    };

    it('cada token, nos dois temas', () => {
      for (const theme of ['dark', 'light'] as const)
        for (const token of PALETTE_TOKENS) {
          const value = themes[theme][tokenVar(token)];
          expect([theme, token, asRef(value ?? '')]).toEqual([
            theme,
            token,
            PALETTE_DEFAULTS[theme][token],
          ]);
        }
    });

    it('as escalas', () => {
      const primitives = {
        ...declarations(readFileSync(`${TOKENS}primitives.css`, 'utf8')),
        ...declarations(brandRoot!),
      };
      for (const [name, value] of Object.entries(PRIMITIVE_DEFAULTS)) {
        const variable = name.startsWith('accent') ? `--tramaki-${name}` : `--shy-${name}`;
        expect([name, primitives[variable]]).toEqual([name, value]);
      }
    });
  },
);

describe('paleta', () => {
  it('sem escolha, sem CSS', () => {
    expect(paletteCss(paletteSchema.parse({}))).toBe('');
  });

  it('a escala mantém a cor escolhida, vai do claro ao escuro e fica em sRGB', () => {
    const scale = generateScale('#e0457b');
    expect(Object.values(scale)).toContain('#e0457b');
    const values = Object.values(scale);
    for (const value of values) expect(value).toMatch(/^#[0-9a-f]{6}$/);
    // Cada passo mais escuro que o anterior.
    const lightness = values.map((value) => contrastRatio(value, '#000000')!);
    for (let i = 1; i < lightness.length; i++) expect(lightness[i]).toBeLessThan(lightness[i - 1]!);
  });

  it('CSS: escalas na raiz, cada tema no seu seletor', () => {
    const css = paletteCss(
      paletteSchema.parse({
        scales: { primary: '#E0457B' },
        dark: { bg: '#101010' },
        light: { text: '#111111' },
      }),
    );
    expect(css).toContain('--shy-primary-600:');
    expect(css).toContain('--tramaki-gradient-hero:');
    expect(css).toContain(":root:root:not([data-theme='light']){--shy-color-bg:#101010}");
    expect(css).toContain(":root:root[data-theme='light']{--shy-color-text:#111111}");
  });

  it('só cor em hexadecimal: nada de CSS de fora', () => {
    for (const value of ['red', '#fff;}body{', 'url(x)', '#12345'])
      expect(paletteSchema.safeParse({ dark: { bg: value } }).success).toBe(false);
    expect(paletteSchema.safeParse({ dark: { nada: '#ffffff' } }).success).toBe(false);
    expect(paletteSchema.safeParse({ scales: { primary: '#ffffff80' } }).success).toBe(false);
    expect(paletteSchema.parse({ dark: { scrim: '#000000AA' } }).dark.scrim).toBe('#000000aa');
  });

  it('o padrão do Tramaki passa no contraste; texto apagado não', () => {
    expect(paletteContrast(paletteSchema.parse({}))).toEqual([]);
    const issues = paletteContrast(paletteSchema.parse({ light: { text: '#cccccc' } }));
    expect(issues).toContainEqual(
      expect.objectContaining({ theme: 'light', foreground: 'text', background: 'bg' }),
    );
    expect(issues.every((issue) => issue.theme === 'light')).toBe(true);
  });

  it('resolve o token pela escala escolhida', () => {
    const palette = paletteSchema.parse({ scales: { primary: '#e0457b' } });
    expect(resolveToken(palette, 'dark', 'primary')).toBe(generateScale('#e0457b')[600]);
    expect(resolveToken(palette, 'dark', 'on-primary')).toBe('#fff');
  });
});
