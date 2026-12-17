import { z } from 'zod';

/** De quanto em quanto tempo a página é revisada, em meses (ADR 0039). */
export const REVIEW_MONTHS = [1, 3, 6, 12] as const;

/** `PUT /pages/:id/review`. Sem responsável e sem prazo, a página sai do controle de revisão. */
export const pageReviewSchema = z
  .object({
    ownerId: z.string().min(1).max(64).nullable(),
    months: z.literal(REVIEW_MONTHS).nullable(),
  })
  .refine((value) => value.ownerId !== null || value.months === null, {
    path: ['ownerId'],
    message: 'Escolha o responsável pela revisão.',
  });
export type PageReviewInput = z.infer<typeof pageReviewSchema>;

export interface PageReview {
  /** Null quando a pessoa saiu ou não vê mais a página: o aviso vai para os admins. */
  owner: { id: string; name: string } | null;
  months: number | null;
  dueAt: string | null;
  overdue: boolean;
  reviewed: { at: string; by: string } | null;
}
