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

/** O que a cor do grafo representa; a pessoa escolhe na legenda. */
export const GRAPH_GROUPINGS = ['topic', 'links', 'space'] as const;
export type GraphGrouping = (typeof GRAPH_GROUPINGS)[number];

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
  grouping: GraphGrouping = 'topic',
): { nodes: GraphNode[]; links: GraphLink[]; topics: GraphTopic[] } {
  const { topicOf, hubs, topics } = findTopics(index, grouping);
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

interface Grouping {
  found: { id: string; name: string; members: string[] }[];
  /** Páginas com destaque: raízes acima dos assuntos e a página que dá nome a cada um. */
  hubs: string[];
  loose: string[];
}

/** Uma página com mais que isso do space não é um assunto: é a capa, e os assuntos estão dentro dela. */
const COVER_SHARE = 0.7;

function findTopics(index: WorkspaceIndex, grouping: GraphGrouping) {
  let { found, hubs, loose } =
    grouping === 'space' ? bySpace(index) : grouping === 'links' ? byLinks(index) : byTree(index);
  // Wiki sem hierarquia: uma cor só não diz nada, então as ligações separam os assuntos.
  if (grouping === 'topic' && found.length < 2) {
    const linked = byLinks(index);
    if (linked.found.length > 1) ({ found, hubs, loose } = linked);
  }

  const topicOf = new Map<string, string>();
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
  return { topicOf, hubs: new Set(hubs), topics };
}

function bySpace(index: WorkspaceIndex): Grouping {
  const found = index.spaces
    .filter((space) => space.pages.length)
    .map(({ id, name, pages }) => ({ id, name, members: pages.map((page) => page.id) }));
  return { found, hubs: [], loose: [] };
}

/**
 * Assunto = ramo da árvore. Em cada space, abre a "capa" (ex.: "Mapa do Conhecimento": a única raiz, ou
 * a que reúne quase todas as páginas) até achar os ramos de verdade: cada página com subpáginas dá nome
 * a um assunto e leva todas as descendentes. Space sem essa divisão é um assunto só.
 */
function byTree(index: WorkspaceIndex): Grouping {
  const result: Grouping = { found: [], hubs: [], loose: [] };
  for (const space of index.spaces) {
    if (!space.pages.length) continue;
    const covers: string[] = [];
    let level = buildPageTree(space.pages);
    for (;;) {
      const cover = level.find((node) => isCover(node, level, space.pages.length));
      if (!cover) break;
      covers.push(cover.id);
      level = level.flatMap((node) => (node === cover ? node.children : [node]));
    }
    const branches = level.filter((node) => node.children.length);
    if (!branches.length) {
      result.found.push({
        id: space.id,
        name: space.name,
        members: space.pages.map((page) => page.id),
      });
      continue;
    }
    result.hubs.push(...covers);
    for (const branch of branches) {
      result.hubs.push(branch.id);
      result.found.push({ id: branch.id, name: branch.title, members: idsOf(branch) });
    }
    result.loose.push(...level.filter((node) => !node.children.length).map((node) => node.id));
  }
  return result;
}

function isCover(node: TreeNode<IndexPage>, level: TreeNode<IndexPage>[], total: number): boolean {
  if (level.length === 1) return node.children.length > 0;
  const branches = node.children.filter((child) => child.children.length).length;
  return branches > 1 && idsOf(node).length > total * COVER_SHARE;
}

/**
 * Comunidades de páginas que se citam mais entre si do que com o resto (método de Louvain, sem sorteio:
 * o mesmo mapa dá sempre os mesmos grupos). A página mais ligada dá nome ao grupo.
 */
function byLinks(index: WorkspaceIndex): Grouping {
  const pages = index.spaces.flatMap((space) => space.pages);
  const weights = new Map(pages.map((page) => [page.id, new Map<string, number>()]));
  const join = (a: string, b: string) => {
    if (a === b || !weights.has(a) || !weights.has(b)) return;
    weights.get(a)!.set(b, 1);
    weights.get(b)!.set(a, 1);
  };
  for (const page of pages) {
    for (const target of page.linksTo) join(page.id, target);
    if (page.parentId) join(page.id, page.parentId);
  }
  const degree = (id: string) => weights.get(id)!.size;

  let groups = new Map(pages.map((page) => [page.id, [page.id]]));
  let graph = weights;
  for (;;) {
    const community = moveNodes(graph);
    const merged = new Map<string, string[]>();
    for (const [id, members] of groups) {
      const target = community.get(id)!;
      merged.set(target, [...(merged.get(target) ?? []), ...members]);
    }
    if (merged.size === groups.size) break;
    // Cada comunidade vira um nó; o peso dentro dela fica na ligação com ela mesma.
    const next = new Map([...merged.keys()].map((id) => [id, new Map<string, number>()]));
    for (const [id, edges] of graph)
      for (const [other, weight] of edges) {
        const row = next.get(community.get(id)!)!;
        const to = community.get(other)!;
        row.set(to, (row.get(to) ?? 0) + weight);
      }
    groups = merged;
    graph = next;
  }

  const result: Grouping = { found: [], hubs: [], loose: [] };
  const title = new Map(pages.map((page) => [page.id, page.title]));
  for (const members of [...groups.values()].sort((a, b) => b.length - a.length)) {
    if (members.length < 2) {
      result.loose.push(...members);
      continue;
    }
    const hub = members.reduce((best, id) => (degree(id) > degree(best) ? id : best));
    result.hubs.push(hub);
    result.found.push({ id: hub, name: title.get(hub)!, members });
  }
  return result;
}

/** Um passo do Louvain: cada nó vai para a comunidade vizinha que mais aumenta a modularidade. */
function moveNodes(graph: Map<string, Map<string, number>>): Map<string, string> {
  const strength = new Map(
    [...graph].map(([id, edges]) => [id, [...edges.values()].reduce((sum, w) => sum + w, 0)]),
  );
  const total = [...strength.values()].reduce((sum, w) => sum + w, 0) || 1;
  const community = new Map([...graph.keys()].map((id) => [id, id]));
  const size = new Map(strength);
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const [id, edges] of graph) {
      const own = community.get(id)!;
      const k = strength.get(id)!;
      size.set(own, size.get(own)! - k);
      const toward = new Map<string, number>([[own, 0]]);
      for (const [other, weight] of edges)
        if (other !== id) {
          const target = community.get(other)!;
          toward.set(target, (toward.get(target) ?? 0) + weight);
        }
      const gain = (target: string) => toward.get(target)! - (size.get(target)! * k) / total;
      let best = own;
      for (const target of toward.keys()) if (gain(target) > gain(best) + 1e-9) best = target;
      community.set(id, best);
      size.set(best, size.get(best)! + k);
      if (best !== own) moved = true;
    }
  }
  return community;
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
  const stretch = Math.sqrt(Math.min(4, Math.max(0.45, aspect)));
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
