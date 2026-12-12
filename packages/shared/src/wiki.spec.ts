import { describe, expect, it } from 'vitest';
import { buildPageTree, pageCreateSchema, slugOr, type PageNode } from './wiki.ts';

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
