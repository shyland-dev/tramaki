import { describe, expect, it } from 'vitest';
import { diffMarkdown } from './diff.ts';

describe('diffMarkdown', () => {
  it('marca linhas iguais, removidas e adicionadas', () => {
    expect(diffMarkdown('# Título\n\nTexto velho\n', '# Título\n\nTexto novo\n')).toEqual([
      { type: 'same', text: '# Título' },
      { type: 'same', text: '' },
      { type: 'removed', text: 'Texto velho' },
      { type: 'added', text: 'Texto novo' },
    ]);
  });

  it('trata o vazio como página nova', () => {
    expect(diffMarkdown('', 'Oi\n')).toEqual([{ type: 'added', text: 'Oi' }]);
  });
});
