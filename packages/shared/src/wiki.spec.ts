import { describe, expect, it } from 'vitest';
import {
  buildPageTree,
  importTitle,
  pageCreateSchema,
  pageImportSchema,
  slugOr,
  stripTitleHeading,
  type PageNode,
} from './wiki.ts';

const node = (id: string, parentId: string | null, title: string, position = 0): PageNode => ({
  id,
  spaceId: 's',
  parentId,
  title,
  slug: id,
  position,
});

describe('wiki', () => {
  it('monta a árvore ordenada por posição e título', () => {
    const tree = buildPageTree([
      node('b', null, 'Beta'),
      node('a', null, 'Alfa'),
      node('a2', 'a', 'Dois', 2),
      node('a1', 'a', 'Um', 1),
    ]);
    expect(tree.map((n) => n.id)).toEqual(['a', 'b']);
    expect(tree[0]?.children.map((n) => n.id)).toEqual(['a1', 'a2']);
  });

  it('filho de pai ausente vai para a raiz', () => {
    expect(buildPageTree([node('x', 'sumiu', 'X')]).map((n) => n.id)).toEqual(['x']);
  });

  it('gera slug a partir do título quando não informado', () => {
    expect(slugOr(undefined, 'Guia de Instalação')).toBe('guia-de-instalacao');
    expect(slugOr(undefined, '!!!')).toBe('pagina');
    expect(slugOr('meu-slug', 'Outro')).toBe('meu-slug');
  });

  it('valida a criação de página', () => {
    expect(pageCreateSchema.safeParse({ title: '  ' }).success).toBe(false);
    expect(pageCreateSchema.safeParse({ title: 'Ok', slug: 'Não Pode' }).success).toBe(false);
    expect(pageCreateSchema.safeParse({ title: 'Ok', parentId: null }).success).toBe(true);
  });
});

describe('importação de Markdown (#128)', () => {
  it('o título vem do nome do arquivo, sem pasta e sem extensão', () => {
    expect(importTitle('Instalação.md')).toBe('Instalação');
    expect(importTitle('vault/notas/Uso.MARKDOWN')).toBe('Uso');
    expect(importTitle('.md')).toBe('Sem título');
  });

  it('tira o # do começo só quando repete o título', () => {
    expect(stripTitleHeading('# Uso\n\nTexto', 'Uso')).toBe('Texto');
    expect(stripTitleHeading('# Outro\n\nTexto', 'Uso')).toBe('# Outro\n\nTexto');
    expect(stripTitleHeading('Texto\n# Uso', 'Uso')).toBe('Texto\n# Uso');
  });

  it('limita a quantidade e o tamanho do lote', () => {
    const file = { name: 'a.md', markdown: 'x' };
    expect(pageImportSchema.safeParse({ files: [file] }).success).toBe(true);
    expect(pageImportSchema.safeParse({ files: [] }).success).toBe(false);
    expect(pageImportSchema.safeParse({ files: Array(51).fill(file) }).success).toBe(false);
    const big = { name: 'b.md', markdown: 'x'.repeat(2_100_000) };
    expect(pageImportSchema.safeParse({ files: [big, big] }).success).toBe(false);
  });
});
