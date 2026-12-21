import { Injectable, inject } from '@angular/core';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { CurrentLocale } from '../i18n/current-locale';
import { TITLES, type TitleKey } from '../i18n/titles';
import { BrandingService } from './branding';

/** Título de uma rota: a chave do texto em `TITLES`, traduzida pela strategy abaixo. */
export function routeTitle(key: TitleKey): string {
  return key;
}

/**
 * Título da rota na aba, no idioma atual e com o nome da marca da instalação (ADR 0044). Trocar o
 * idioma troca o título na hora. Carrega na abertura do app: não importar o `I18n` aqui, porque ele
 * traz os dicionários inteiros.
 */
@Injectable({ providedIn: 'root' })
export class BrandTitleStrategy extends TitleStrategy {
  private readonly branding = inject(BrandingService);
  private readonly current = inject(CurrentLocale);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    if (key === undefined) return;
    // Uma chave fora da lista (routeTitle não deixa) aparece como veio.
    this.branding.setTitle(
      () => (TITLES[this.current.locale()] as Record<string, string>)[key] ?? key,
    );
  }
}
