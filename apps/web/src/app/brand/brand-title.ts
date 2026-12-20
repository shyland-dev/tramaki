import { Injectable, inject } from '@angular/core';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { I18n } from '../i18n/i18n';
import type { Messages } from '../i18n/pt-br';
import { BrandingService } from './branding';

export type TitleKey = keyof Messages['titles'];

/** Título de uma rota: a chave do texto em `titles`, traduzida pela strategy abaixo. */
export function routeTitle(key: TitleKey): string {
  return key;
}

/**
 * Título da rota na aba, no idioma atual e com o nome da marca da instalação (ADR 0044). Trocar o
 * idioma troca o título na hora.
 */
@Injectable({ providedIn: 'root' })
export class BrandTitleStrategy extends TitleStrategy {
  private readonly branding = inject(BrandingService);
  private readonly i18n = inject(I18n);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    if (key === undefined) return;
    const titles = (): Record<string, string> => this.i18n.t().titles;
    // Uma chave fora do dicionário (routeTitle não deixa) aparece como veio.
    this.branding.setTitle(() => titles()[key] ?? key);
  }
}
