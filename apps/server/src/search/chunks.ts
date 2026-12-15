/**
 * Tamanho alvo de um trecho, em caracteres. O modelo foi treinado com textos de até 128 tokens
 * (~400 caracteres em português, mais o título que entra junto).
 */
export const CHUNK_CHARS = 400;

/**
 * Divide o Markdown da página em trechos para a busca semântica (ADR 0027): junta parágrafos
 * (separados por linha em branco) até ~400 caracteres; um parágrafo maior é cortado em linhas e,
 * se preciso, no meio. Página vazia vira um trecho vazio (o título ainda entra no embedding).
 */
export function chunkMarkdown(markdown: string, max = CHUNK_CHARS): string[] {
  const blocks = markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .flatMap((block) => (block.length <= max ? [block] : split(block, max)));
  const chunks: string[] = [];
  let current = '';
  for (const block of blocks) {
    if (current && current.length + block.length + 2 > max) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${block}` : block;
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [''];
}

/** Parágrafo grande: linhas inteiras quando cabem, senão pedaços de `max` caracteres. */
function split(block: string, max: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const line of block.split('\n')) {
    for (let start = 0; start < Math.max(line.length, 1); start += max) {
      const piece = line.slice(start, start + max);
      if (current && current.length + piece.length + 1 > max) {
        parts.push(current);
        current = '';
      }
      current = current ? `${current}\n${piece}` : piece;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

/** Trecho em uma linha para o resultado da busca. */
export function chunkSnippet(text: string, max = 200): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max).trimEnd()}…`;
}
