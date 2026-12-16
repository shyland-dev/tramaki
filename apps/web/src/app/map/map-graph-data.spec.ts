import type { IndexPage, WorkspaceIndex } from '@tramaki/shared';
import {
  buildMapGraph,
  OTHER_TOPIC,
  TOPIC_COLORS,
  topicCenters,
  wrapTitle,
} from './map-graph-data';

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

const oneSpace = (pages: IndexPage[]): WorkspaceIndex => ({
  ...index,
  spaces: [{ id: 's', name: 'Base', slug: 'base', description: null, pages }],
});

describe('buildMapGraph', () => {
  it('cria um nó por página e marca as publicadas; space sem divisão é um assunto só', () => {
    const { nodes, topics } = buildMapGraph(index, false);
    expect(nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(topics.map(({ id, name, color, count }) => ({ id, name, color, count }))).toEqual([
      { id: 's1', name: 'Guia', color: TOPIC_COLORS[0], count: 2 },
      { id: 's2', name: 'API', color: TOPIC_COLORS[1], count: 1 },
    ]);
    expect(nodes.find((n) => n.id === 'c')!.color).toBe(TOPIC_COLORS[1]);
    expect(nodes.filter((n) => n.published).map((n) => n.id)).toEqual(['a']);
  });

  it('cada ramo abaixo da raiz é um assunto, com todas as descendentes', () => {
    const { nodes, topics, links } = buildMapGraph(
      oneSpace([
        page({ id: 'raiz', spaceId: 's' }),
        page({ id: 'front', spaceId: 's', parentId: 'raiz', linksTo: ['angular', 'back'] }),
        page({ id: 'angular', spaceId: 's', parentId: 'front' }),
        page({ id: 'signals', spaceId: 's', parentId: 'angular' }),
        page({ id: 'back', spaceId: 's', parentId: 'raiz', position: 1 }),
        page({ id: 'nest', spaceId: 's', parentId: 'back' }),
        page({ id: 'solta', spaceId: 's', parentId: 'raiz', position: 2 }),
      ]),
      false,
    );
    expect(topics.map((topic) => [topic.id, topic.count])).toEqual([
      ['front', 3],
      ['back', 2],
      [OTHER_TOPIC, 1],
    ]);
    const topicOf = new Map(nodes.map((n) => [n.id, n.topicId]));
    expect(topicOf.get('signals')).toBe('front');
    expect(topicOf.get('raiz')).toBeNull();
    expect(nodes.filter((n) => n.hub).map((n) => n.id)).toEqual(['raiz', 'front', 'back']);
    // Só a ligação dentro do assunto ganha a cor dele.
    expect(links.map((l) => [l.target, l.color])).toEqual([
      ['angular', TOPIC_COLORS[0]],
      ['back', null],
    ]);
  });

  it('página solta ao lado da capa não junta tudo num assunto só', () => {
    const areas = ['front', 'back'].flatMap((area, i) => [
      page({ id: area, spaceId: 's', parentId: 'capa', position: i }),
      page({ id: `${area}1`, spaceId: 's', parentId: area }),
      page({ id: `${area}2`, spaceId: 's', parentId: area }),
    ]);
    const { topics, nodes } = buildMapGraph(
      oneSpace([
        page({ id: 'capa', spaceId: 's' }),
        ...areas,
        page({ id: 'solta', spaceId: 's', position: 1 }),
      ]),
      false,
    );
    expect(topics.map((topic) => [topic.id, topic.count])).toEqual([
      ['front', 3],
      ['back', 3],
      [OTHER_TOPIC, 1],
    ]);
    expect(nodes.find((n) => n.id === 'capa')).toMatchObject({ hub: true, topicId: null });
  });

  describe('outros critérios de cor', () => {
    // Dois grupos que se citam, com uma única citação entre eles e sem hierarquia.
    const trio = (name: string, extra: string[] = []) => [
      page({ id: `${name}1`, spaceId: 's', linksTo: [`${name}2`, `${name}3`, ...extra] }),
      page({ id: `${name}2`, spaceId: 's', linksTo: [`${name}3`] }),
      page({ id: `${name}3`, spaceId: 's' }),
    ];
    const flat = oneSpace([
      ...trio('a', ['b1']),
      ...trio('b'),
      page({ id: 'solta', spaceId: 's' }),
    ]);
    const groups = (index: WorkspaceIndex, grouping: 'topic' | 'links' | 'space') =>
      buildMapGraph(index, false, grouping).topics.map((topic) => [topic.id, topic.count]);

    it('ligações: páginas que se citam ficam juntas, com o nome da mais ligada', () => {
      const expected = [
        ['a1', 3],
        ['b1', 3],
        [OTHER_TOPIC, 1],
      ];
      expect(groups(flat, 'links')).toEqual(expected);
      // Sem subpáginas, o critério padrão cai nas ligações.
      expect(groups(flat, 'topic')).toEqual(expected);
    });

    it('space: uma cor por space', () => {
      expect(groups(flat, 'space')).toEqual([['s', 7]]);
      expect(groups(index, 'space')).toEqual([
        ['s1', 2],
        ['s2', 1],
      ]);
    });
  });

  it('com muitos assuntos, cor e forma juntas não se repetem e o excesso vira "outras"', () => {
    const pages = Array.from({ length: 26 }, (_, i) => [
      page({ id: `h${i}`, spaceId: 's' }),
      page({ id: `p${i}`, spaceId: 's', parentId: `h${i}` }),
    ]).flat();
    const { topics } = buildMapGraph(oneSpace(pages), false);
    expect(topics).toHaveLength(25);
    expect(new Set(topics.slice(0, 24).map((topic) => topic.color + topic.shape)).size).toBe(24);
    expect(topics.at(-1)).toMatchObject({ id: OTHER_TOPIC, count: 4 });
  });

  it('quebra o título comprido perto do meio', () => {
    expect(wrapTitle('Redes')).toEqual(['Redes']);
    expect(wrapTitle('Arquitetura de Software')).toEqual(['Arquitetura', 'de Software']);
    expect(wrapTitle('Telecomunicações')).toEqual(['Telecomunicações']);
  });

  it('em tela alta os grupos se espalham para baixo', () => {
    const { topics } = buildMapGraph(index, false);
    const centers = [
      ...topicCenters([...topics, ...topics.map((t) => ({ ...t, id: t.id + 2 }))], 0.5).values(),
    ];
    const span = (axis: 'x' | 'y') =>
      Math.max(...centers.map((c) => c[axis])) - Math.min(...centers.map((c) => c[axis]));
    expect(span('y')).toBeGreaterThan(span('x'));
  });

  it('junta citações nos dois sentidos e ignora alvos inexistentes e autocitação', () => {
    const { links, nodes } = buildMapGraph(index, false);
    expect(links).toMatchObject([
      { source: 'a', target: 'b', kind: 'cites' },
      { source: 'c', target: 'a', kind: 'cites' },
    ]);
    // 'x' não existe: não conta no grau.
    expect(nodes.find((n) => n.id === 'a')!.degree).toBe(1);
  });

  it('com hierarquia, liga a página-mãe à subpágina', () => {
    const { links } = buildMapGraph(index, true);
    expect(links).toContainEqual(
      expect.objectContaining({ source: 'a', target: 'b', kind: 'parent' }),
    );
    expect(links).toHaveLength(3);
  });
});
