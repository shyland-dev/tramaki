import type { PromotionStatus } from '@tramaki/shared';
import { storedLocale } from '../i18n/locale';

/** Cor do selo de cada estado (o texto do selo diz o estado; a cor não é a única pista). */
export const STATUS_INTENTS: Record<PromotionStatus, 'info' | 'success' | 'danger' | 'neutral'> = {
  open: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

/** Data e hora no idioma escolhido (ADR 0020). */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(storedLocale(), { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(iso),
  );
}
