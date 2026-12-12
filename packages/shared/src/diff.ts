import { diffLines } from 'diff';
import type { RevisionSummary } from './revision.ts';

/** Uma linha do diff: igual, adicionada ou removida (ADR 0005: diff por linhas do Markdown). */
export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

/** Diff entre duas revisões de uma página. `from` null = página vazia (antes da primeira revisão). */
export interface RevisionDiff {
  from: RevisionSummary | null;
  to: RevisionSummary;
  lines: DiffLine[];
  added: number;
  removed: number;
}

/** Compara dois Markdown linha a linha. */
export function diffMarkdown(before: string, after: string): DiffLine[] {
  const lines: DiffLine[] = [];
  for (const part of diffLines(before, after)) {
    const type = part.added ? 'added' : part.removed ? 'removed' : 'same';
    // O último pedaço termina em "\n"; sem o corte viraria uma linha vazia extra.
    for (const text of part.value.replace(/\n$/, '').split('\n')) lines.push({ type, text });
  }
  return lines;
}

/** Corpo do 409 do salvamento manual: a revisão mais recente, para mostrar quem salvou. */
export interface StaleRevisionError {
  message: string;
  code: 'stale_revision';
  latest: RevisionSummary;
}
