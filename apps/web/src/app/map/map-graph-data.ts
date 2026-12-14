import type { WorkspaceIndex } from '@tramaki/shared';

/** Cores dos spaces no grafo: tokens da lib e da marca, em ordem (repete depois do sexto). */
export const SPACE_COLORS = [
  'var(--shy-primary-400)',
  'var(--shy-info-400)',
  'var(--tramaki-accent-300)',
  'var(--shy-danger-400)',
  'var(--shy-warning-400)',
  'var(--shy-success-300)',
];

export interface GraphNode {
  id: string;
  title: string;
  spaceId: string;
  color: string;
  published: boolean;
  /** Quantas ligações (citações) entram e saem: define o tamanho do nó. */
  degree: number;
  // Posição e velocidade, preenchidas pelo d3-force.
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  /** `cites`: link [[ ]] no texto; `parent`: página-mãe → subpágina. */
  kind: 'cites' | 'parent';
}

export interface GraphLegend {
  id: string;
  name: string;
  color: string;
}

/**
 * Grafo do Mapa (#161): cada página é um nó, colorido pelo space. As arestas são as citações
 * ([[Título]]) e, com `withHierarchy`, a ligação da página-mãe com a subpágina. Citação repetida nos
 * dois sentidos vira uma aresta só.
 */
export function buildMapGraph(
  index: WorkspaceIndex,
  withHierarchy: boolean,
): { nodes: GraphNode[]; links: GraphLink[]; legend: GraphLegend[] } {
  const legend = index.spaces.map((space, i) => ({
    id: space.id,
    name: space.name,
    color: SPACE_COLORS[i % SPACE_COLORS.length]!,
  }));
  const colorOf = new Map(legend.map((item) => [item.id, item.color]));
  const pages = index.spaces.flatMap((space) => space.pages);
  const ids = new Set(pages.map((page) => page.id));

  const links: GraphLink[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const target of page.linksTo) {
      if (!ids.has(target) || target === page.id) continue;
      const key = [page.id, target].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: page.id, target, kind: 'cites' });
    }
    if (withHierarchy && page.parentId && ids.has(page.parentId)) {
      links.push({ source: page.parentId, target: page.id, kind: 'parent' });
    }
  }

  const nodes = pages.map<GraphNode>((page) => ({
    id: page.id,
    title: page.title,
    spaceId: page.spaceId,
    color: colorOf.get(page.spaceId) ?? SPACE_COLORS[0]!,
    published: page.production !== null,
    degree: new Set([...page.linksTo, ...page.linkedFrom].filter((id) => ids.has(id))).size,
  }));
  return { nodes, links, legend };
}
