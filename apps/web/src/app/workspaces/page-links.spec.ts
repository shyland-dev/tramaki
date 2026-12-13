import type { PageNode } from '@tramaki/shared';
import { describe, expect, it } from 'vitest';
import { matchPages } from './page-links';

const page = (id: string, title: string): PageNode => ({
  id,
  title,
  spaceId: 's',
  parentId: null,
  slug: id,
  position: 0,
});

describe('matchPages', () => {
  const pages = [
    page('a', 'Instalação'),
    page('b', 'Deploy no Pi'),
    page('c', 'Guia de instalação'),
  ];

  it('ignora maiúsculas e acentos', () => {
    expect(matchPages(pages, 'INSTALACAO').map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('consulta vazia lista todas, até o limite', () => {
    expect(matchPages(pages, '')).toHaveLength(3);
    expect(matchPages(pages, '', 2)).toHaveLength(2);
  });
});
