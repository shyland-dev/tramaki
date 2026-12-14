import type { IndexPage, WorkspaceIndex } from '@tramaki/shared';
import { buildMapGraph, SPACE_COLORS } from './map-graph-data';

const page = (over: Partial<IndexPage> & { id: string; spaceId: string }): IndexPage => ({
  title: over.id,
  slug: over.id,
  parentId: null,
  position: 0,
  path: over.id,
  summary: '',
  headings: [],
  linksTo: [],
  linkedFrom: [],
  production: null,
  updatedAt: null,
  ...over,
});

const index: WorkspaceIndex = {
  workspace: { id: 'w', name: 'Docs', slug: 'docs' },
  generatedAt: '2026-12-14T00:00:00.000Z',
  totals: { spaces: 2, pages: 4, links: 3, published: 1 },
  spaces: [
    {
      id: 's1',
      name: 'Guia',
      slug: 'guia',
      description: null,
      pages: [
        page({
          id: 'a',
          spaceId: 's1',
          linksTo: ['b', 'x'],
          linkedFrom: ['b'],
          production: { revisionNumber: 1, publishedAt: '2026-12-14T00:00:00.000Z' },
        }),
        page({ id: 'b', spaceId: 's1', parentId: 'a', linksTo: ['a'], linkedFrom: ['a'] }),
      ],
    },
    {
      id: 's2',
      name: 'API',
      slug: 'api',
      description: null,
      pages: [page({ id: 'c', spaceId: 's2', linksTo: ['a', 'c'] })],
    },
  ],
};

describe('buildMapGraph', () => {
  it('cria um nó por página, colorido pelo space, e marca as publicadas', () => {
    const { nodes, legend } = buildMapGraph(index, false);
    expect(nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(legend).toEqual([
      { id: 's1', name: 'Guia', color: SPACE_COLORS[0] },
      { id: 's2', name: 'API', color: SPACE_COLORS[1] },
    ]);
    expect(nodes.find((n) => n.id === 'c')!.color).toBe(SPACE_COLORS[1]);
    expect(nodes.filter((n) => n.published).map((n) => n.id)).toEqual(['a']);
  });

  it('junta citações nos dois sentidos e ignora alvos inexistentes e autocitação', () => {
    const { links, nodes } = buildMapGraph(index, false);
    expect(links).toEqual([
      { source: 'a', target: 'b', kind: 'cites' },
      { source: 'c', target: 'a', kind: 'cites' },
    ]);
    // 'x' não existe: não conta no grau.
    expect(nodes.find((n) => n.id === 'a')!.degree).toBe(1);
  });

  it('com hierarquia, liga a página-mãe à subpágina', () => {
    const { links } = buildMapGraph(index, true);
    expect(links).toContainEqual({ source: 'a', target: 'b', kind: 'parent' });
    expect(links).toHaveLength(3);
  });
});
