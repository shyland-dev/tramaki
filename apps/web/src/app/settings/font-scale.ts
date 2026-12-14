/**
 * Tamanho da fonte (#160). A unidade da lib (--shy-responsive-unit) é `0.1rem + 0.1vmin`: mudar o
 * font-size do <html> (em %) escala texto, espaços e controles juntos, sem quebrar o layout.
 * Fica no aparelho (localStorage) e é aplicado no main.ts antes do Angular subir, sem piscar.
 * Não importa a @shyland-dev/ui: este arquivo entra no bundle inicial (ADR 0016).
 */
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';

export const FONT_SCALES: { value: FontScale; label: string; percent: string }[] = [
  { value: 'sm', label: 'Pequena', percent: '90%' },
  { value: 'md', label: 'Padrão', percent: '100%' },
  { value: 'lg', label: 'Grande', percent: '112.5%' },
  { value: 'xl', label: 'Muito grande', percent: '125%' },
];

const STORAGE_KEY = 'tramaki.font-scale';

export function storedFontScale(): FontScale {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return FONT_SCALES.some((scale) => scale.value === value) ? (value as FontScale) : 'md';
  } catch {
    return 'md';
  }
}

/** Aplica no <html>; o padrão limpa o estilo e volta ao tamanho do navegador. */
export function applyFontScale(scale: FontScale): void {
  const percent = FONT_SCALES.find((item) => item.value === scale)?.percent ?? '100%';
  document.documentElement.style.fontSize = scale === 'md' ? '' : percent;
}

export function setFontScale(scale: FontScale): void {
  applyFontScale(scale);
  try {
    if (scale === 'md') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, scale);
  } catch {
    // Sem localStorage (modo privado restrito): vale só nesta aba.
  }
}
