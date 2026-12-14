import { Injectable, computed, signal } from '@angular/core';
import { en } from './en';
import { saveLocale, storedLocale, type Locale } from './locale';
import { ptBr, type Messages } from './pt-br';

const DICTIONARIES: Record<Locale, Messages> = { 'pt-BR': ptBr, en };

/**
 * Textos do idioma atual fora de componentes e serviços (ex.: mensagens de erro montadas em
 * funções soltas). Lê a mesma escolha do serviço, então nunca diverge dele.
 */
export function currentMessages(): Messages {
  return DICTIONARIES[storedLocale()];
}

/**
 * Idioma atual e os textos dele (ADR 0020). Os templates usam `i18n.t().tela.chave`; trocar o
 * idioma vale na hora, sem recarregar. Datas saem com `Intl` no locale atual.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  readonly locale = signal<Locale>(storedLocale());
  readonly t = computed(() => DICTIONARIES[this.locale()]);

  set(locale: Locale): void {
    saveLocale(locale);
    this.locale.set(locale);
  }

  /** Data (e hora, se pedida) no idioma atual. */
  date(value: string | Date, options: Intl.DateTimeFormatOptions = { dateStyle: 'short' }): string {
    return new Intl.DateTimeFormat(this.locale(), options).format(new Date(value));
  }
}
