import { describe, expect, it } from 'vitest';
import { foldText, searchQuerySchema, searchSnippet, searchTerms } from './search.ts';

describe('busca', () => {
  it('ignora acentos e maiúsculas', () => {
    expect(foldText('Instalação NO Windows')).toBe('instalacao no windows');
    expect(searchTerms('  Instalação, windows-11! ')).toEqual(['instalacao', 'windows', '11']);
  });

  it('limita a busca a 8 palavras e exige 2 letras', () => {
    expect(searchTerms('a b c d e f g h i j')).toHaveLength(8);
    expect(searchQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
    expect(searchQuerySchema.parse({ q: 'guia' })).toEqual({
      q: 'guia',
      stage: 'staging',
      mode: 'text',
    });
    expect(searchQuerySchema.parse({ q: 'guia', mode: 'semantic' }).mode).toBe('semantic');
    expect(() => searchQuerySchema.parse({ q: 'guia', mode: 'vetor' })).toThrow();
  });

  it('o trecho é a linha onde a palavra aparece, cortada em volta dela', () => {
    const markdown = '# Guia\n\nIntrodução.\n\nPasso de instalação no Windows.';
    expect(searchSnippet(markdown, ['instalacao'])).toBe('Passo de instalação no Windows.');
    expect(searchSnippet(markdown, ['linux'])).toBe('');
    const long = `${'x'.repeat(200)} alvo ${'y'.repeat(200)}`;
    const snippet = searchSnippet(long, ['alvo'], 60);
    expect(snippet).toContain('alvo');
    expect(snippet.startsWith('…') && snippet.endsWith('…')).toBe(true);
  });
});
