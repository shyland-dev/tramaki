import { buildPageTree, type IndexPage, type TreeNode, type WorkspaceIndex } from '@tramaki/shared';

/**
 * Cores dos assuntos (packages/brand/theme.css), em ordem fixa e conferidas para daltonismo nos dois
 * temas. Passou de oito assuntos, a forma muda: cor e forma juntas nunca se repetem.
 */
export const TOPIC_COLORS = Array.from({ length: 8 }, (_, i) => `var(--tramaki-topic-${i + 1})`);
export const TOPIC_SHAPES = ['circle', 'square', 'diamond'] as const;
const NEUTRAL = 'var(--shy-color-text-muted)';
/** Páginas soltas e assuntos além do limite de cores e formas. */
export const OTHER_TOPIC = 'other';

export type TopicShape = (typeof TOPIC_SHAPES)[number];

export interface GraphTopic {
  id: string;
  /** Vazio em `OTHER_TOPIC`: o nome vem do idioma da tela. */
  name: string;
  color: string;
  shape: TopicShape;
  count: number;
}

export interface GraphNode {
  id: string;
  title: string;
  /** Assunto da página; null nas páginas-raiz, que ficam acima de todos. */
  topicId: string | null;
  /** `hub`: raiz ou página que dá nome ao assunto (maior e sempre com o título). */
  hub: boolean;
  color: string;
  shape: TopicShape;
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
  /** Assunto em comum das duas pontas, ou null. */
  topicId: string | null;
  color: string | null;
}

/**
 * Grafo do Mapa (#161): cada página é um nó, colorido pelo assunto. As arestas são as citações
 * ([[Título]]) e, com `withHierarchy`, a ligação da página-mãe com a subpágina. Citação repetida nos
 * dois sentidos vira uma aresta só.
 */
export function buildMapGraph(
  index: WorkspaceIndex,
  withHierarchy: boolean,
): { nodes: GraphNode[]; links: GraphLink[]; topics: GraphTopic[] } {
  const { topicOf, hubs, topics } = findTopics(index);
  const topicById = new Map(topics.map((topic) => [topic.id, topic]));
  const pages = index.spaces.flatMap((space) => space.pages);
  const ids = new Set(pages.map((page) => page.id));

  const links: GraphLink[] = [];
  const connect = (source: string, target: string, kind: GraphLink['kind']) => {
    const topicId = topicOf.get(source) ?? null;
    const shared = topicId !== null && topicId === topicOf.get(target) ? topicId : null;
    const color = shared ? topicById.get(shared)!.color : null;
    links.push({ source, target, kind, topicId: shared, color });
  };
  const seen = new Set<string>();
  for (const page of pages) {
    for (const target of page.linksTo) {
      if (!ids.has(target) || target === page.id) continue;
      const key = [page.id, target].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      connect(page.id, target, 'cites');
    }
    if (withHierarchy && page.parentId && ids.has(page.parentId))
      connect(page.parentId, page.id, 'parent');
  }

  const nodes = pages.map<GraphNode>((page) => {
    const topicId = topicOf.get(page.id) ?? null;
    const topic = topicId ? topicById.get(topicId) : undefined;
    return {
      id: page.id,
      title: page.title,
      topicId,
      hub: hubs.has(page.id),
      color: topic?.color ?? NEUTRAL,
      shape: topic?.shape ?? 'circle',
      published: page.production !== null,
      degree: new Set([...page.linksTo, ...page.linkedFrom].filter((id) => ids.has(id))).size,
    };
  });
  return { nodes, links, topics };
}

/**
 * Assunto = ramo da árvore. Em cada space, desce pelas páginas-raiz únicas (ex.: "Mapa do
 * Conhecimento") até o primeiro nível com mais de uma página: ali, cada página com subpáginas dá nome
 * a um assunto e leva todas as descendentes. Space sem essa divisão é um assunto só.
 */
function findTopics(index: WorkspaceIndex) {
  const topicOf = new Map<string, string>();
  const hubs = new Set<string>();
  const found: { id: string; name: string; members: string[] }[] = [];
  const loose: string[] = [];

  for (const space of index.spaces) {
    if (!space.pages.length) continue;
    const roots: string[] = [];
    let level = buildPageTree(space.pages);
    while (level.length === 1 && level[0]!.children.length) {
      roots.push(level[0]!.id);
      level = level[0]!.children;
    }
    const branches = level.filter((node) => node.children.length);
    if (!branches.length) {
      found.push({ id: space.id, name: space.name, members: space.pages.map((page) => page.id) });
      continue;
    }
    for (const id of roots) hubs.add(id);
    for (const branch of branches) {
      hubs.add(branch.id);
      found.push({ id: branch.id, name: branch.title, members: idsOf(branch) });
    }
    loose.push(...level.filter((node) => !node.children.length).map((node) => node.id));
  }

  const limit = TOPIC_COLORS.length * TOPIC_SHAPES.length;
  const topics: GraphTopic[] = found.slice(0, limit).map(({ id, name, members }, i) => {
    for (const member of members) topicOf.set(member, id);
    return {
      id,
      name,
      color: TOPIC_COLORS[i % TOPIC_COLORS.length]!,
      shape: TOPIC_SHAPES[Math.floor(i / TOPIC_COLORS.length)]!,
      count: members.length,
    };
  });
  const others = [...loose, ...found.slice(limit).flatMap((topic) => topic.members)];
  if (others.length) {
    for (const id of others) topicOf.set(id, OTHER_TOPIC);
    topics.push({
      id: OTHER_TOPIC,
      name: '',
      color: NEUTRAL,
      shape: 'circle',
      count: others.length,
    });
  }
  return { topicOf, hubs, topics };
}

function idsOf(node: TreeNode<IndexPage>): string[] {
  return [node.id, ...node.children.flatMap(idsOf)];
}

/**
 * Centro de cada assunto, numa elipse com a proporção da tela (`aspect` = largura ÷ altura): no celular
 * em pé o grafo cresce para baixo e aproveita a altura.
 */
export function topicCenters(
  topics: GraphTopic[],
  aspect: number,
): Map<string, { x: number; y: number }> {
  if (topics.length < 2) return new Map(topics.map((topic) => [topic.id, { x: 0, y: 0 }]));
  const size = (topic: GraphTopic) => 30 * Math.sqrt(topic.count) + 20;
  const total = topics.reduce((sum, topic) => sum + size(topic), 0);
  const radius = Math.max(total / Math.PI, size(topics[0]!));
  const stretch = Math.sqrt(Math.min(2.2, Math.max(0.5, aspect)));
  const centers = new Map<string, { x: number; y: number }>();
  // O primeiro fica no topo, no meio: dois lado a lado ali batiam os títulos na tela estreita.
  let walked = -size(topics[0]!) / 2;
  for (const topic of topics) {
    // Cada assunto ocupa no contorno um trecho do tamanho dele.
    const angle = ((walked + size(topic) / 2) / total) * 2 * Math.PI - Math.PI / 2;
    walked += size(topic);
    centers.set(topic.id, {
      x: Math.cos(angle) * radius * stretch,
      y: (Math.sin(angle) * radius) / stretch,
    });
  }
  return centers;
}

/** Título em até duas linhas parecidas, para caber ao lado do grupo vizinho na tela estreita. */
export function wrapTitle(title: string, max = 14): string[] {
  if (title.length <= max) return [title];
  const middle = title.length / 2;
  const spaces = [...title.matchAll(/ /g)].map((match) => match.index);
  if (!spaces.length) return [title];
  const at = spaces.reduce((best, i) =>
    Math.abs(i - middle) < Math.abs(best - middle) ? i : best,
  );
  return [title.slice(0, at), title.slice(at + 1)];
}

/** Contorno do nó em SVG, centrado em 0,0 e com área parecida entre as formas. */
export function shapePath(shape: TopicShape, r: number): string {
  if (shape === 'square') {
    const s = r * 0.89;
    return `M${-s} ${-s}H${s}V${s}H${-s}Z`;
  }
  if (shape === 'diamond') {
    const s = r * 1.25;
    return `M0 ${-s}L${s} 0L0 ${s}L${-s} 0Z`;
  }
  return `M${-r} 0A${r} ${r} 0 1 0 ${r} 0A${r} ${r} 0 1 0 ${-r} 0Z`;
}
