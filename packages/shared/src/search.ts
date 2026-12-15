import { z } from 'zod';

// Busca por workspace, no Staging ou na Produção: full-text por palavras (ADR 0014) ou semântica,
// por significado, com o modelo local (ADR 0027).

export const SEARCH_STAGES = ['staging', 'production'] as const;
export type SearchStage = (typeof SEARCH_STAGES)[number];

export const SEARCH_MODES = ['text', 'semantic'] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Digite ao menos 2 letras.').max(200),
  stage: z.enum(SEARCH_STAGES).default('staging'),
  mode: z.enum(SEARCH_MODES).default('text'),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export interface SearchHit {
  pageId: string;
  spaceId: string;
  title: string;
  /** Trecho do conteúdo onde a busca aparece (Markdown, uma linha). */
  snippet: string;
}

/** Minúsculas e sem acentos: "Instalação" e "instalacao" viram o mesmo texto. */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

/** Palavras da busca (sem acento, até 8), usadas como prefixo: "instal" acha "instalação". */
export function searchTerms(query: string): string[] {
  return foldText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
}

/** Primeira linha do conteúdo que contém alguma palavra da busca, cortada em volta dela. */
export function searchSnippet(markdown: string, terms: string[], max = 160): string {
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    const folded = foldText(line);
    const hit = Math.min(...terms.map((term) => folded.indexOf(term)).filter((at) => at >= 0));
    if (!Number.isFinite(hit)) continue;
    if (line.length <= max) return line;
    const start = Math.max(0, hit - 40);
    const end = start + max;
    return `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${end < line.length ? '…' : ''}`;
  }
  return '';
}
