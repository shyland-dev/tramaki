/**
 * Idioma do app (ADR 0020). Padrão: o do navegador (`pt*` → pt-BR, senão inglês); a escolha nas
 * Configurações fica no aparelho. Aplicado no main.ts antes do Angular subir (`<html lang>`).
 * Não importa a @shyland-dev/ui: este arquivo entra no bundle inicial (ADR 0016).
 */
export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** Nome de cada idioma no próprio idioma (o seletor mostra assim). */
export const LOCALE_NAMES: Record<Locale, string> = {
  'pt-BR': 'Português (Brasil)',
  en: 'English',
};

const STORAGE_KEY = 'tramaki.locale';

export function browserLocale(): Locale {
  const languages = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  const first = languages[0] ?? (typeof navigator === 'undefined' ? '' : navigator.language);
  return first?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

export function storedLocale(): Locale {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if ((LOCALES as readonly string[]).includes(value ?? '')) return value as Locale;
  } catch {
    // Sem localStorage: segue o navegador.
  }
  return browserLocale();
}

export function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale;
}

/** Guarda a escolha; voltar ao idioma do navegador limpa a chave. */
export function saveLocale(locale: Locale): void {
  applyLocale(locale);
  try {
    if (locale === browserLocale()) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Sem localStorage (modo privado restrito): vale só nesta aba.
  }
}
