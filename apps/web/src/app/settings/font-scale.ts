/**
 * Tamanho da fonte (#160). A lib define `html { font-size: var(--shy-text-md) }`, um valor fluido
 * que cresce com a tela, e a unidade dela (--shy-responsive-unit) é `0.1rem + 0.1vmin`: mudar o
 * font-size do <html> escala texto, espaços e controles juntos, sem quebrar o layout.
 * Cada opção multiplica o valor fluido da lib (#193): com porcentagens fixas, o Padrão ficava
 * maior que o Grande em telas largas. O Padrão é um pouco menor que o da lib.
 * Fica no aparelho (localStorage) e é aplicado no main.ts antes do Angular subir, sem piscar.
 * Não importa a @shyland-dev/ui: este arquivo entra no bundle inicial (ADR 0016).
 */
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';

export const FONT_SCALES: { value: FontScale; label: string; factor: number }[] = [
  { value: 'sm', label: 'Pequena', factor: 0.8 },
  { value: 'md', label: 'Padrão', factor: 0.9 },
  { value: 'lg', label: 'Grande', factor: 1.1 },
  { value: 'xl', label: 'Muito grande', factor: 1.25 },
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

/** Aplica no <html>: o valor fluido da lib vezes o fator da opção. */
export function applyFontScale(scale: FontScale): void {
  const factor = FONT_SCALES.find((item) => item.value === scale)?.factor ?? 0.9;
  document.documentElement.style.fontSize = `calc(var(--shy-text-md) * ${factor})`;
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
