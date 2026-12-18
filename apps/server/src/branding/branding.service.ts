import { createHash } from 'node:crypto';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { eq, schema, type Db } from '@tramaki/db';
import {
  BRAND_ICON_MIN_SIZE,
  BRAND_ICON_TYPES,
  BRAND_IMAGE_MAX_BYTES,
  BRAND_IMAGES,
  BRAND_LOGO_TYPES,
  DEFAULT_PALETTE,
  paletteCss,
  paletteSchema,
  resolveToken,
  brandName,
  type BrandImage,
  type Branding,
  type BrandingUpdate,
} from '@tramaki/shared';
import { z } from 'zod';
import { recordInstanceEvent } from '../admin/instance.js';
import { writeSetting } from '../admin/instance-settings.js';
import { imageType } from '../attachments/image-type.js';
import type { Actor, DbOrTx } from '../audit/audit.js';
import { DB } from '../db/db.token.js';

const { instanceSetting } = schema;
const KEY = 'branding';

/** Como fica no banco: as imagens vão junto, em base64, porque são poucas e pequenas. */
const storedSchema = z.object({
  name: z.string().default(''),
  images: z
    .partialRecord(
      z.enum(BRAND_IMAGES),
      z.object({ type: z.string(), data: z.string(), version: z.string() }),
    )
    .default({}),
  palette: paletteSchema.catch(DEFAULT_PALETTE).default(DEFAULT_PALETTE),
});
type Stored = z.infer<typeof storedSchema>;
type StoredImage = NonNullable<Stored['images'][BrandImage]>;

export interface BrandImageFile {
  type: string;
  data: Buffer;
  version: string;
}

const LABELS: Record<BrandImage, string> = {
  logo: 'O logo',
  logoLight: 'O logo do tema claro',
  icon: 'O ícone',
};

/** Marca da instalação (ADR 0044). Lida a cada uso: muda pelo /admin, sem reiniciar o server. */
@Injectable()
export class BrandingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async get(): Promise<Branding> {
    return view(await this.read(this.db));
  }

  /** Nome para emails, avisos e commits. */
  name(): Promise<string> {
    return brandNameOf(this.db);
  }

  async image(image: BrandImage): Promise<BrandImageFile | null> {
    const found = (await this.read(this.db)).images[image];
    return found
      ? { type: found.type, data: Buffer.from(found.data, 'base64'), version: found.version }
      : null;
  }

  async update(actor: Actor, input: BrandingUpdate): Promise<Branding> {
    // Confere tudo antes de abrir a transação: uma imagem ruim não grava nada.
    const files = BRAND_IMAGES.flatMap((image) => {
      const value = input.images[image];
      if (value === undefined) return [];
      return [{ image, file: value === null ? null : checkImage(image, value) }];
    });
    return this.db.transaction(async (tx) => {
      const before = await this.read(tx);
      const next: Stored = {
        name: input.name,
        images: { ...before.images },
        palette: input.palette ?? before.palette,
      };
      for (const { image, file } of files) {
        if (file) next.images[image] = file;
        else delete next.images[image];
      }
      await writeSetting(tx, KEY, next);
      await recordInstanceEvent(tx, {
        actor,
        action: 'branding.updated',
        target: { type: 'branding', id: null, label: brandName(next) },
        data: {
          from: before.name,
          to: next.name,
          images: files.map(({ image }) => image),
          palette: input.palette !== undefined,
        },
      });
      return view(next);
    });
  }

  private read(db: DbOrTx): Promise<Stored> {
    return readStored(db);
  }
}

async function readStored(db: DbOrTx): Promise<Stored> {
  const [row] = await db.select().from(instanceSetting).where(eq(instanceSetting.key, KEY));
  const parsed = storedSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : { name: '', images: {}, palette: DEFAULT_PALETTE };
}

/** Nome do produto nesta instalação, para quem não tem o serviço à mão (auth, MCP). */
export async function brandNameOf(db: DbOrTx): Promise<string> {
  return brandName(await readStored(db));
}

function view(stored: Stored): Branding {
  return {
    name: stored.name,
    images: Object.fromEntries(
      BRAND_IMAGES.map((image) => [image, stored.images[image]?.version ?? null]),
    ) as Branding['images'],
    palette: stored.palette,
    css: paletteCss(stored.palette),
    themeColor: resolveToken(stored.palette, 'dark', 'bg'),
  };
}

/** Confere a imagem pelo conteúdo: o tipo do `data:` URL é o que o navegador diz, e não conta. */
function checkImage(image: BrandImage, dataUrl: string): StoredImage {
  const base64 = /^data:[^,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl)?.[1];
  if (!base64) throw new BadRequestException(`${LABELS[image]} não veio como imagem.`);
  const data = Buffer.from(base64, 'base64');
  if (data.length > BRAND_IMAGE_MAX_BYTES)
    throw new BadRequestException(`${LABELS[image]} passa de 256 KB.`);
  const type = imageType(data);
  const allowed: readonly string[] = image === 'icon' ? BRAND_ICON_TYPES : BRAND_LOGO_TYPES;
  if (!type || !allowed.includes(type))
    throw new BadRequestException(
      image === 'icon'
        ? 'O ícone precisa ser PNG ou SVG.'
        : `${LABELS[image]} precisa ser PNG, SVG ou WebP.`,
    );
  if (image === 'icon' && type === 'image/png') {
    const { width, height } = pngSize(data);
    if (width !== height || width < BRAND_ICON_MIN_SIZE)
      throw new BadRequestException(
        `O ícone precisa ser quadrado, com pelo menos ${BRAND_ICON_MIN_SIZE} px de lado (veio ${width}×${height}).`,
      );
  }
  const version = createHash('sha256').update(data).digest('base64url').slice(0, 16);
  return { type, data: base64, version };
}

/** Largura e altura de um PNG, do cabeçalho IHDR. */
export function pngSize(data: Buffer): { width: number; height: number } {
  if (data.length < 24 || data.toString('latin1', 12, 16) !== 'IHDR')
    return { width: 0, height: 0 };
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}
