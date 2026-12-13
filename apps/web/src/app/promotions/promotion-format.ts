import type { PromotionStatus } from '@tramaki/shared';

/** Cor do selo de cada estado (o texto do selo diz o estado; a cor não é a única pista). */
export const STATUS_INTENTS: Record<PromotionStatus, 'info' | 'success' | 'danger' | 'neutral'> = {
  open: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}
