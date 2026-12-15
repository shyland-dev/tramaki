import { describe, expect, it } from 'vitest';
import { chunkMarkdown, chunkSnippet } from './chunks.js';

describe('trechos da busca semântica', () => {
  it('junta parágrafos até o limite e respeita a ordem', () => {
    const chunks = chunkMarkdown('um\n\ndois\n\ntrês', 9);
    expect(chunks).toEqual(['um\n\ndois', 'três']);
  });

  it('corta parágrafo maior que o limite em linhas e no meio da linha', () => {
    const long = 'a'.repeat(25);
    const chunks = chunkMarkdown(`linha 1\nlinha 2\n${long}`, 10);
    expect(chunks.every((chunk) => chunk.length <= 10)).toBe(true);
    expect(chunks.join('').replace(/\s/g, '')).toBe(`linha1linha2${long}`);
  });

  it('página vazia vira um trecho vazio', () => {
    expect(chunkMarkdown('')).toEqual(['']);
    expect(chunkMarkdown('\n\n  \n')).toEqual(['']);
  });

  it('resumo em uma linha, cortado', () => {
    expect(chunkSnippet('# Título\n\ntexto  aqui')).toBe('# Título texto aqui');
    expect(chunkSnippet('x'.repeat(10), 4)).toBe('xxxx…');
  });
});
