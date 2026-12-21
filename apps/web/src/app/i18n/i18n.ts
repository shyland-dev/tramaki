import { Injectable, computed, inject } from '@angular/core';
import { appName, withBrandName } from '../brand/branding';
import { CurrentLocale } from './current-locale';
import { en } from './en';
import { saveLocale, storedLocale, type Locale } from './locale';
import { ptBr, type Messages } from './pt-br';

const DICTIONARIES: Record<Locale, Messages> = { 'pt-BR': ptBr, en };

/**
 * Textos do idioma atual fora de componentes e serviços (ex.: mensagens de erro montadas em
 * funções soltas). Lê a mesma escolha do serviço, então nunca diverge dele.
 */
export function currentMessages(): Messages {
  return branded(DICTIONARIES[storedLocale()], appName());
}

/** Uma cópia dos textos por idioma e nome: trocar de marca é raro. */
const cache = new Map<string, Messages>();

/** Os textos com "Tramaki" trocado pelo nome da marca da instalação (white-label, ADR 0044). */
function branded(messages: Messages, name: string): Messages {
  if (name === 'Tramaki') return messages;
  const key = `${messages === en ? 'en' : 'pt-BR'}|${name}`;
  let found = cache.get(key);
  if (!found) {
    found = rename(messages, name) as Messages;
    cache.set(key, found);
  }
  return found;
}

function rename(value: unknown, name: string): unknown {
  if (typeof value === 'string') return withBrandName(value, name);
  if (Array.isArray(value)) return value.map((item) => rename(item, name));
  if (typeof value === 'function') {
    // Só as funções que escrevem o nome; o que entra como parâmetro (um título, um nome de pessoa) é
    // conteúdo e passa sem troca.
    if (!value.toString().includes('Tramaki')) return value;
    const text = value as (...args: unknown[]) => unknown;
    return (...args: unknown[]) => {
      const kept: string[] = [];
      const safe = args.map((arg) =>
        typeof arg === 'string' && arg.includes('Tramaki')
          ? `\uE000${kept.push(arg) - 1}\uE000`
          : arg,
      );
      return withBrandName(String(text(...safe)), name).replace(
        /\uE000(\d+)\uE000/g,
        (_, index: string) => kept[Number(index)]!,
      );
    };
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rename(item, name)]),
    );
  return value;
}

/**
 * Idioma atual e os textos dele (ADR 0020). Os templates usam `i18n.t().tela.chave`; trocar o
 * idioma vale na hora, sem recarregar. Datas saem com `Intl` no locale atual.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  readonly locale = inject(CurrentLocale).locale;
  readonly t = computed(() => branded(DICTIONARIES[this.locale()], appName()));

  set(locale: Locale): void {
    saveLocale(locale);
    this.locale.set(locale);
  }

  /** Data (e hora, se pedida) no idioma atual. */
  date(value: string | Date, options: Intl.DateTimeFormatOptions = { dateStyle: 'short' }): string {
    return new Intl.DateTimeFormat(this.locale(), options).format(new Date(value));
  }
}
