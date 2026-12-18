import { Controller, Get, NotFoundException, Param, Query, Req, Res } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import {
  BRAND_IMAGES,
  brandImageUrl,
  brandName,
  type BrandImage,
  type Branding,
} from '@tramaki/shared';
import type { Request, Response } from 'express';
import { BrandingService, pngSize, type BrandImageFile } from './branding.service.js';

const pngSizes = (data: Buffer) => {
  const { width, height } = pngSize(data);
  return `${width}x${height}`;
};

// Público: a tela de login, o ícone da aba e o app instalado mostram a marca antes de qualquer login.
@AllowAnonymous()
@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get()
  get(): Promise<Branding> {
    return this.branding.get();
  }

  /** Manifesto do PWA com o nome e o ícone da instalação. */
  @Get('manifest.webmanifest')
  async manifest(@Res() response: Response): Promise<void> {
    const branding = await this.branding.get();
    const icon = branding.images.icon ? await this.branding.image('icon') : null;
    response
      .set({ 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' })
      .send(JSON.stringify(webManifest(branding, icon)));
  }

  @Get(':image')
  async image(
    @Param('image') image: string,
    @Query('v') version: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    if (!BRAND_IMAGES.includes(image as BrandImage)) throw new NotFoundException();
    const file = await this.branding.image(image as BrandImage);
    if (!file) throw new NotFoundException('Sem imagem da marca');
    response.set({
      'Content-Type': file.type,
      // Um SVG pode ter script: nunca age como página do app (como os anexos, ADR 0033).
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      // A versão vai no endereço: com ela, a imagem não muda nunca.
      'Cache-Control':
        version === file.version ? 'public, max-age=31536000, immutable' : 'public, no-cache',
      ETag: `"${file.version}"`,
    });
    if (request.fresh) {
      response.status(304).end();
      return;
    }
    response.send(file.data);
  }
}

/** O manifesto de sempre, com o nome e o ícone da marca quando há. */
export function webManifest(
  branding: Branding,
  icon: BrandImageFile | null,
): Record<string, unknown> {
  const name = brandName(branding);
  return {
    name,
    short_name: name,
    description: 'Wiki colaborativa com rascunho, revisão e publicação.',
    lang: 'pt-BR',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    id: '/',
    display: 'standalone',
    orientation: 'any',
    theme_color: branding.themeColor,
    background_color: branding.themeColor,
    categories: ['productivity', 'education'],
    // Endereços absolutos: o manifesto mora em /api/branding, e os relativos partiriam dali.
    // Sem versão "maskable": recortado em círculo, um ícone qualquer perderia as bordas.
    icons: icon
      ? [
          {
            src: brandImageUrl('icon', icon.version),
            type: icon.type,
            // O Android só instala com o tamanho declarado de um PNG; um SVG vale para todos.
            sizes: icon.type === 'image/png' ? pngSizes(icon.data) : 'any',
            purpose: 'any',
          },
        ]
      : [
          { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/brand/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          { src: '/brand/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
  };
}
