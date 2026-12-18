import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
// Só tipos: o título da aba usa isto desde a abertura, e o `@tramaki/shared` inteiro pesaria o bundle
// inicial (ADR 0016). Os helpers abaixo repetem os de lá e são conferidos no spec.
import type { BrandImage, Branding } from '@tramaki/shared';

const DEFAULT_NAME = 'Tramaki';
const DEFAULT_BRANDING: Branding = {
  name: '',
  images: { logo: null, logoLight: null, icon: null },
};

export const brandImageUrl = (image: BrandImage, version: string): string =>
  `/api/branding/${image}?v=${version}`;

/** Troca o nome do produto num texto (como `withBrandName` do shared). */
export function withBrandName(text: string, name: string): string {
  if (!name || name === DEFAULT_NAME) return text;
  return text.replace(/(?<![\w./-])Tramaki(?![\w/-])/g, () => name);
}

/** localStorage: a última marca vista, para a abertura já sair com ela (o index.html também lê). */
export const BRANDING_KEY = 'tramaki.branding';

function stored(): Branding {
  try {
    const value = JSON.parse(localStorage.getItem(BRANDING_KEY) ?? 'null') as Branding | null;
    if (value && typeof value.name === 'string' && value.images) return value;
  } catch {
    // Valor estragado: fica o padrão.
  }
  return DEFAULT_BRANDING;
}

/**
 * Marca da instalação (white-label, ADR 0044). Fora da classe para os textos soltos (`currentMessages`)
 * lerem o mesmo nome.
 */
export const branding = signal<Branding>(stored());

/** Nome que aparece para as pessoas. */
export const appName = computed(() => branding().name || DEFAULT_NAME);

/** Marca da instalação: carrega, aplica no ícone e no título da aba e guarda para a próxima abertura. */
@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly title = inject(Title);
  /** Título pedido pela rota ou pela tela, ainda com o nome padrão, e o nome do que está aberto. */
  private readonly rawTitle = signal<{ text: string; prefix?: string }>({
    text: this.title.getTitle(),
  });

  readonly current = branding.asReadonly();
  readonly name = appName;

  constructor() {
    effect(() => {
      const { text, prefix } = this.rawTitle();
      const branded = withBrandName(text, appName());
      this.title.setTitle(prefix ? `${prefix} · ${branded}` : branded);
    });
    effect(() => applyIcon(branding().images.icon));
  }

  /** Busca a marca no server. Sem rede, fica a guardada. */
  async load(): Promise<void> {
    try {
      const response = await fetch('/api/branding', { credentials: 'same-origin' });
      if (response.ok) this.apply((await response.json()) as Branding);
    } catch {
      // Offline: a guardada vale.
    }
  }

  apply(value: Branding): void {
    branding.set(value);
    try {
      localStorage.setItem(BRANDING_KEY, JSON.stringify(value));
    } catch {
      // Sem localStorage (modo privado): só não guarda.
    }
  }

  /**
   * Título da aba; "Tramaki" vira o nome da marca. `prefix` é conteúdo (o nome de uma página) e não é
   * trocado.
   */
  setTitle(title: string, prefix?: string): void {
    this.rawTitle.set({ text: title, prefix });
  }

  image(image: BrandImage): string | null {
    const version = branding().images[image];
    return version ? brandImageUrl(image, version) : null;
  }
}

/** Ícone da aba e da Tela de Início do iPhone. */
function applyIcon(version: string | null): void {
  const href = version ? brandImageUrl('icon', version) : null;
  for (const [selector, fallback] of [
    ['link[rel="icon"]', 'brand/favicon.svg'],
    ['link[rel="apple-touch-icon"]', 'brand/apple-touch-icon.png'],
  ] as const) {
    const link = document.head.querySelector<HTMLLinkElement>(selector);
    if (!link) continue;
    link.href = href ?? fallback;
    if (selector === 'link[rel="icon"]') link.removeAttribute('type');
  }
}
