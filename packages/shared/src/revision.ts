import { z } from 'zod';
import type { Locale } from './locale.ts';

/** De onde veio a revisão: salvamento manual, fim de sessão colaborativa ou agente de IA (MCP). */
export const REVISION_ORIGINS = ['session', 'manual', 'mcp', 'import'] as const;
export type RevisionOrigin = (typeof REVISION_ORIGINS)[number];

export const REVISION_ORIGIN_LABELS_BY_LOCALE: Record<Locale, Record<RevisionOrigin, string>> = {
  'pt-BR': {
    session: 'Sessão ao vivo',
    manual: 'Salva à mão',
    mcp: 'Agente de IA',
    import: 'Importada',
  },
  en: {
    session: 'Live session',
    manual: 'Saved manually',
    mcp: 'AI agent',
    import: 'Imported',
  },
};

export const REVISION_ORIGIN_LABELS = REVISION_ORIGIN_LABELS_BY_LOCALE['pt-BR'];

/** Tamanho máximo do documento (JSON) de uma revisão. */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** Documento do editor (JSON do ProseMirror); a estrutura é validada no server pelo schema do editor. */
export type DocumentJson = { type: 'doc'; content?: unknown[] } & Record<string, unknown>;

export const revisionCreateSchema = z.object({
  content: z
    .object({ type: z.literal('doc') })
    .loose()
    .refine(
      (doc) => JSON.stringify(doc).length <= MAX_DOCUMENT_BYTES,
      'O documento passou de 1 MB.',
    ),
  /** Revisão que o editor abriu; se outra foi salva depois, o server recusa (409) para não sobrescrever. */
  baseRevisionId: z.string().min(1).nullable(),
});
export type RevisionCreate = z.infer<typeof revisionCreateSchema>;

export interface RevisionSummary {
  id: string;
  number: number;
  origin: RevisionOrigin;
  createdAt: string;
  author: { id: string; name: string } | null;
}

export interface Revision extends RevisionSummary {
  content: DocumentJson;
  contentMd: string;
}
