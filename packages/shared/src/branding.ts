import { z } from 'zod';
import { DEFAULT_PALETTE, paletteSchema, type Palette } from './palette.ts';

// Marca da instalação (white-label, ADR 0044): o admin troca nome, logo e ícone em /admin → Aparência.

/** Nome do produto quando a instalação não tem marca própria. */
export const DEFAULT_BRAND_NAME = 'Tramaki';
export const BRAND_NAME_MAX = 40;
/** Cada imagem da marca: aparece em toda tela, então precisa ser leve. */
export const BRAND_IMAGE_MAX_BYTES = 256 * 1024;
/** O ícone vira o do app instalado: o Android pede pelo menos 512 px. */
export const BRAND_ICON_MIN_SIZE = 512;

/** `logo`: cabeçalho e login. `logoLight`: o mesmo, para o tema claro. `icon`: favicon e app. */
export const BRAND_IMAGES = ['logo', 'logoLight', 'icon'] as const;
export type BrandImage = (typeof BRAND_IMAGES)[number];

export const BRAND_LOGO_TYPES = ['image/png', 'image/svg+xml', 'image/webp'] as const;
export const BRAND_ICON_TYPES = ['image/png', 'image/svg+xml'] as const;

/** GET /api/branding: público, porque a tela de login também mostra a marca. */
export interface Branding {
  /** Vazio: a instalação usa o nome padrão. */
  name: string;
  /** Versão de cada imagem enviada, para o endereço mudar quando ela muda; null: sem imagem. */
  images: Record<BrandImage, string | null>;
  /** Cores escolhidas (vazio: as do Tramaki). */
  palette: Palette;
  /** A paleta em CSS, pronta para aplicar por cima dos temas. Vazio sem paleta. */
  css: string;
  /** Cor da barra do navegador e do app instalado: o fundo do tema escuro. */
  themeColor: string;
}

export const DEFAULT_BRANDING: Branding = {
  name: '',
  images: { logo: null, logoLight: null, icon: null },
  palette: DEFAULT_PALETTE,
  css: '',
  themeColor: '#060f0d',
};

/** Nome que aparece para as pessoas. */
export const brandName = (branding: Pick<Branding, 'name'>): string =>
  branding.name || DEFAULT_BRAND_NAME;

/** Endereço público de uma imagem da marca. */
export const brandImageUrl = (image: BrandImage, version: string): string =>
  `/api/branding/${image}?v=${version}`;

/**
 * PUT /api/admin/branding. Imagem: `data:` URL para trocar, null para tirar, ausente para manter.
 * O tipo e o tamanho de verdade são conferidos no server, pelo conteúdo.
 */
export const brandingUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .max(BRAND_NAME_MAX)
    .refine((name) => !/[<>\p{Cc}]/u.test(name), 'O nome não pode ter < > nem quebras de linha.'),
  images: z
    .object(
      Object.fromEntries(
        BRAND_IMAGES.map((image) => [
          image,
          z
            .string()
            // Folga para o base64; o limite de verdade é conferido no server, já decodificado.
            .max(BRAND_IMAGE_MAX_BYTES * 2)
            .startsWith('data:')
            .nullable()
            .optional(),
        ]),
      ) as Record<BrandImage, z.ZodOptional<z.ZodNullable<z.ZodString>>>,
    )
    .default({}),
  /** Ausente: mantém a paleta salva. */
  palette: paletteSchema.optional(),
});
export type BrandingUpdate = z.infer<typeof brandingUpdateSchema>;

/**
 * Troca o nome do produto num texto pela marca da instalação. Só a palavra inteira: "Tramaki-Webhook"
 * e endereços ficam como estão.
 */
export function withBrandName(text: string, name: string): string {
  if (!name || name === DEFAULT_BRAND_NAME) return text;
  return text.replace(/(?<![\w./-])Tramaki(?![\w/-])/g, () => name);
}
