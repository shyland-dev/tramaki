/** Formatos que o navegador mostra e em que o conteúdo é conferido pela assinatura do arquivo. */
const SIGNATURES: [type: string, test: (data: Buffer) => boolean][] = [
  ['image/png', (d) => d.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  ['image/jpeg', (d) => d.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))],
  ['image/gif', (d) => /^GIF8[79]a$/.test(d.toString('latin1', 0, 6))],
  [
    'image/webp',
    (d) => d.toString('latin1', 0, 4) === 'RIFF' && d.toString('latin1', 8, 12) === 'WEBP',
  ],
  ['image/avif', (d) => /^ftypavi[fs]$/.test(d.toString('latin1', 4, 12))],
  [
    'image/svg+xml',
    (d) =>
      /^(?:\uFEFF)?\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(
        d.toString('utf8', 0, 4096),
      ),
  ],
];

/** Tipo da imagem pelo conteúdo (o que o navegador diz não conta), ou null se não é imagem. */
export function imageType(data: Buffer): string | null {
  return SIGNATURES.find(([, test]) => test(data))?.[0] ?? null;
}
