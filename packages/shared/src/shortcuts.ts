import { z } from 'zod';

/** O que a pessoa marcou numa página (ADR 0040). Só ela vê. */
export interface PageMarks {
  favorite: boolean;
  following: boolean;
}

/** `PUT /pages/:id/marks`: muda só o que vier. */
export const pageMarksSchema = z
  .object({ favorite: z.boolean(), following: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export type PageMarksInput = z.infer<typeof pageMarksSchema>;

export interface ShortcutPage {
  id: string;
  title: string;
  spaceName: string;
}

/** `GET /workspaces/:id/shortcuts`. */
export interface Shortcuts {
  favorites: ShortcutPage[];
  /** Abertas por último, da mais nova para a mais antiga. */
  recent: ShortcutPage[];
}

export const MAX_RECENT = 8;
