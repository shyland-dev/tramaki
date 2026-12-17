const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** Tamanho legível: 1536 → "1,5 KB" (base 1024). */
export function formatBytes(bytes: number, locale: string): string {
  const unit = Math.min(
    bytes < 1 ? 0 : Math.floor(Math.log(bytes) / Math.log(1024)),
    UNITS.length - 1,
  );
  const value = bytes / 1024 ** unit;
  return `${value.toLocaleString(locale, { maximumFractionDigits: value < 10 ? 1 : 0 })} ${UNITS[unit]}`;
}
