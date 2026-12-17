import type { GraphLink, GraphNode } from './map-graph-data';
import { shapePath } from './map-graph-data';

/** Título de um assunto (ou da raiz), em pixels da tela. */
export interface HubLabel {
  id: string;
  x: number;
  y: number;
  lines: string[];
  /** Metade da largura estimada. */
  half: number;
  dim: boolean;
}

/** Tudo o que aparece num quadro do grafo. */
export interface GraphScene {
  nodes: GraphNode[];
  links: GraphLink[];
  view: { x: number; y: number; k: number };
  hubLabels: HubLabel[];
  /** Altura da linha dos títulos, em pixels. */
  line: number;
  radius(node: GraphNode): number;
  dimmed(node: GraphNode): boolean;
  /** Título ao lado do ponto; null = sem título. */
  label(node: GraphNode): string | null;
  /** Contorno forte: sob o cursor, com foco ou escolhida. */
  marked(node: GraphNode): boolean;
  linkActive(link: GraphLink): boolean;
  linkDimmed(link: GraphLink): boolean;
}

/** Densidade máxima do desenho: acima de 2 o olho não vê diferença e o celular pinta o dobro. */
const MAX_DENSITY = 2;

/**
 * Desenho do grafo em Canvas (ADR 0017): mover e dar zoom repintam um bitmap, sem refazer centenas de
 * elementos SVG. As cores vêm dos tokens do tema, resolvidos pelo navegador e guardados até o tema mudar.
 */
export class GraphPainter {
  private readonly context: CanvasRenderingContext2D;
  private readonly colors = new Map<string, string>();
  private readonly shapes = new Map<string, Path2D>();
  private width = 0;
  private height = 0;
  private density = 1;
  private font = '';

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
  }

  /** Ajusta o bitmap ao tamanho na tela e relê a letra. */
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.density = Math.min(devicePixelRatio || 1, MAX_DENSITY);
    this.canvas.width = Math.round(width * this.density);
    this.canvas.height = Math.round(height * this.density);
    const style = getComputedStyle(this.canvas);
    this.font = `${style.fontSize} ${style.fontFamily}`;
  }

  /** O tema mudou: as cores são lidas de novo no próximo desenho. */
  resetColors(): void {
    this.colors.clear();
  }

  clear(): void {
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  paint(scene: GraphScene): void {
    this.clear();
    if (!this.width || !this.height) return;
    const { x, y, k } = scene.view;
    const d = this.density;
    this.context.setTransform(d * k, 0, 0, d * k, d * x, d * y);
    for (const link of scene.links) this.link(scene, link);
    this.context.setLineDash([]);
    for (const node of scene.nodes) if (this.visible(scene, node)) this.node(scene, node);
    // Os títulos têm tamanho fixo na tela: o zoom não encolhe nem estica.
    this.context.setTransform(d, 0, 0, d, 0, 0);
    this.context.textAlign = 'center';
    this.context.textBaseline = 'alphabetic';
    this.context.lineJoin = 'round';
    this.context.font = this.font;
    for (const node of scene.nodes) {
      const text = this.visible(scene, node) ? scene.label(node) : null;
      if (!text) continue;
      this.context.globalAlpha = scene.dimmed(node) ? 0.2 : 1;
      const top = ((node.y ?? 0) + scene.radius(node)) * k + y;
      this.text(text, (node.x ?? 0) * k + x, top + scene.line);
    }
    this.context.font = `bold ${this.font}`;
    for (const hub of scene.hubLabels) {
      this.context.globalAlpha = hub.dim ? 0.2 : 1;
      hub.lines.forEach((text, i) => this.text(text, hub.x, hub.y + i * scene.line));
    }
    this.context.globalAlpha = 1;
  }

  private visible({ view: { x, y, k }, line }: GraphScene, node: GraphNode): boolean {
    const [left, top] = [(node.x ?? 0) * k + x, (node.y ?? 0) * k + y];
    const margin = 30 * k + line * 8;
    return (
      left > -margin && left < this.width + margin && top > -margin && top < this.height + margin
    );
  }

  private link(scene: GraphScene, link: GraphLink): void {
    const { context } = this;
    const [from, to] = [link.source as GraphNode, link.target as GraphNode];
    const active = scene.linkActive(link);
    context.globalAlpha = scene.linkDimmed(link) ? 0.08 : active ? 1 : link.color ? 0.5 : 0.35;
    context.strokeStyle = this.color(
      active ? 'var(--shy-color-primary)' : (link.color ?? 'var(--shy-color-border-strong)'),
    );
    context.lineWidth = active ? 2.5 : 1.5;
    context.setLineDash(link.kind === 'parent' ? [4, 4] : []);
    context.beginPath();
    context.moveTo(from.x ?? 0, from.y ?? 0);
    context.lineTo(to.x ?? 0, to.y ?? 0);
    context.stroke();
  }

  private node(scene: GraphScene, node: GraphNode): void {
    const { context } = this;
    const r = scene.radius(node);
    const [x, y] = [node.x ?? 0, node.y ?? 0];
    context.globalAlpha = scene.dimmed(node) ? 0.2 : 1;
    context.lineWidth = 2;
    context.translate(x, y);
    // Anel = página publicada.
    if (node.published) {
      context.strokeStyle = this.color('var(--shy-color-success-text)');
      context.beginPath();
      context.arc(0, 0, r + 4, 0, Math.PI * 2);
      context.stroke();
    }
    const shape = this.shape(node, r);
    context.fillStyle = this.color(node.color);
    context.fill(shape);
    context.strokeStyle = this.color(
      scene.marked(node) ? 'var(--shy-color-text)' : 'var(--shy-color-bg)',
    );
    context.stroke(shape);
    context.translate(-x, -y);
  }

  private text(text: string, x: number, y: number): void {
    const { context } = this;
    context.lineWidth = 3;
    context.strokeStyle = this.color('var(--shy-color-surface-sunken)');
    context.strokeText(text, x, y);
    context.fillStyle = this.color('var(--shy-color-text)');
    context.fillText(text, x, y);
  }

  private shape(node: GraphNode, r: number): Path2D {
    const key = `${node.shape}${r}`;
    let path = this.shapes.get(key);
    if (!path) this.shapes.set(key, (path = new Path2D(shapePath(node.shape, r))));
    return path;
  }

  /** O canvas não entende `var()`: o navegador resolve a cor num elemento e ela fica guardada. */
  private color(value: string): string {
    let color = this.colors.get(value);
    if (color === undefined) {
      const { style } = this.canvas;
      const before = style.color;
      style.color = value;
      color = getComputedStyle(this.canvas).color;
      style.color = before;
      this.colors.set(value, color);
    }
    return color;
  }
}
