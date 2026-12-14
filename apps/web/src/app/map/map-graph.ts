import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { IconButtonComponent, IconComponent, TooltipDirective } from '@shyland-dev/ui';
import type { WorkspaceIndex } from '@tramaki/shared';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
} from 'd3-force';
import { buildMapGraph, type GraphLink, type GraphNode } from './map-graph-data';
import { I18n } from '../i18n/i18n';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
/** Até quantos pixels de movimento um toque no nó ainda conta como clique (abre a página). */
const CLICK_SLOP = 5;

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'node'; node: GraphNode; startX: number; startY: number; moved: boolean }
  | { kind: 'pinch'; distance: number; zoom: number };

/**
 * Grafo do Mapa (#161, ADR 0017): páginas como nós (cor do space, anel = publicada) e citações
 * [[ ]] como arestas; a hierarquia (mãe → subpágina) entra tracejada. Layout do d3-force em SVG,
 * num chunk lazy (@defer na tela do Mapa). Zoom com roda ou pinça, arrastar o fundo move a vista,
 * arrastar um nó o reposiciona e um clique (ou Enter) abre a página.
 */
@Component({
  selector: 'app-map-graph',
  imports: [IconButtonComponent, IconComponent, TooltipDirective],
  templateUrl: './map-graph.html',
  styleUrl: './map-graph.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapGraph {
  protected readonly i18n = inject(I18n);
  readonly index = input.required<WorkspaceIndex>();
  readonly workspaceSlug = input.required<string>();
  readonly withHierarchy = input(true);

  private readonly router = inject(Router);
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');

  protected readonly graph = computed(() => buildMapGraph(this.index(), this.withHierarchy()));
  /** Sobe a cada tick do d3-force: o template relê as posições. */
  protected readonly frame = signal(0);
  protected readonly view = signal({ x: 0, y: 0, k: 1 });
  protected readonly hovered = signal<string | null>(null);
  protected readonly transform = computed(() => {
    const { x, y, k } = this.view();
    return `translate(${x} ${y}) scale(${k})`;
  });
  /** Vizinhos do nó sob o cursor (ou com foco): eles e as arestas deles ficam em destaque. */
  protected readonly neighbors = computed(() => {
    const id = this.hovered();
    if (!id) return null;
    const set = new Set([id]);
    for (const link of this.graph().links) {
      const [a, b] = [endId(link.source), endId(link.target)];
      if (a === id) set.add(b);
      if (b === id) set.add(a);
    }
    return set;
  });
  /** Com muitas páginas, os títulos só aparecem de perto (ou no destaque). */
  protected readonly showLabels = computed(
    () => this.graph().nodes.length <= 40 || this.view().k >= 1.2,
  );

  private simulation: Simulation<GraphNode, GraphLink> | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  /** Enquadra sozinho enquanto o layout assenta, até a pessoa mexer no zoom ou arrastar. */
  private autoFit = true;

  constructor() {
    effect((onCleanup) => {
      const { nodes, links } = this.graph();
      this.autoFit = true;
      const simulation = forceSimulation(nodes)
        .force(
          'link',
          forceLink<GraphNode, GraphLink>(links)
            .id((node) => node.id)
            .distance((link) => (link.kind === 'parent' ? 50 : 80))
            .strength((link) => (link.kind === 'parent' ? 0.6 : 0.3)),
        )
        .force('charge', forceManyBody().strength(-220))
        .force('center', forceCenter(0, 0))
        .force(
          'collide',
          forceCollide<GraphNode>((node) => this.radius(node) + 6),
        )
        .on('tick', () => {
          this.frame.update((n) => n + 1);
          // Acompanha o layout enquanto ele assenta (o enquadramento de um tick só ficava torto
          // quando os nós ainda se espalhavam depois dele).
          if (this.autoFit && simulation.alpha() < 0.5) this.fit();
        });
      this.simulation = simulation;
      onCleanup(() => simulation.stop());
    });
    inject(DestroyRef).onDestroy(() => this.simulation?.stop());
  }

  protected radius(node: GraphNode): number {
    return 6 + Math.min(node.degree, 8) * 1.5;
  }

  protected label(node: GraphNode): string {
    return node.title.length > 28 ? `${node.title.slice(0, 27)}…` : node.title;
  }

  protected linkEnd(link: GraphLink, end: 'source' | 'target'): GraphNode {
    return link[end] as GraphNode;
  }

  protected dimmed(id: string): boolean {
    const set = this.neighbors();
    return !!set && !set.has(id);
  }

  protected linkActive(link: GraphLink): boolean {
    const id = this.hovered();
    return !!id && (endId(link.source) === id || endId(link.target) === id);
  }

  protected open(node: GraphNode): void {
    void this.router.navigate(['/w', this.workspaceSlug(), 'p', node.id]);
  }

  // ---- Zoom ----

  protected zoomBy(factor: number, center?: { x: number; y: number }): void {
    this.autoFit = false;
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const cx = center?.x ?? rect.width / 2;
    const cy = center?.y ?? rect.height / 2;
    this.view.update(({ x, y, k }) => {
      const next = clamp(k * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = next / k;
      return { x: cx - (cx - x) * ratio, y: cy - (cy - y) * ratio, k: next };
    });
  }

  /** Enquadra todas as páginas na área visível. */
  protected fit(): void {
    const nodes = this.graph().nodes;
    const rect = this.svg().nativeElement.getBoundingClientRect();
    if (!nodes.length || !rect.width) return;
    const xs = nodes.map((node) => node.x ?? 0);
    const ys = nodes.map((node) => node.y ?? 0);
    const [minX, maxX, minY, maxY] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    const pad = 60;
    const k = clamp(
      Math.min(rect.width / (maxX - minX + pad * 2), rect.height / (maxY - minY + pad * 2)),
      MIN_ZOOM,
      1.6,
    );
    this.view.set({
      x: rect.width / 2 - ((minX + maxX) / 2) * k,
      y: rect.height / 2 - ((minY + maxY) / 2) * k,
      k,
    });
  }

  protected onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.zoomBy(Math.exp(-event.deltaY * 0.0015), this.local(event));
  }

  // ---- Arrastar (fundo = mover a vista; nó = reposicionar; dois dedos = pinça) ----

  protected onPointerDown(event: PointerEvent): void {
    const point = this.local(event);
    this.pointers.set(event.pointerId, point);
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.releaseNode();
      this.gesture = { kind: 'pinch', distance: distance(a!, b!), zoom: this.view().k };
      return;
    }
    const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node');
    const node = id ? this.graph().nodes.find((item) => item.id === id) : undefined;
    this.gesture = node
      ? { kind: 'node', node, startX: point.x, startY: point.y, moved: false }
      : { kind: 'pan', x: point.x, y: point.y };
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return;
    const point = this.local(event);
    this.pointers.set(event.pointerId, point);
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.kind === 'pinch' && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const center = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const target = clamp(
        gesture.zoom * (distance(a!, b!) / gesture.distance),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      this.zoomBy(target / this.view().k, center);
    } else if (gesture.kind === 'pan') {
      this.autoFit = false;
      this.view.update((view) => ({
        ...view,
        x: view.x + point.x - gesture.x,
        y: view.y + point.y - gesture.y,
      }));
      gesture.x = point.x;
      gesture.y = point.y;
    } else if (gesture.kind === 'node') {
      if (Math.hypot(point.x - gesture.startX, point.y - gesture.startY) > CLICK_SLOP) {
        gesture.moved = true;
      }
      if (!gesture.moved) return;
      this.autoFit = false;
      const { x, y, k } = this.view();
      gesture.node.fx = (point.x - x) / k;
      gesture.node.fy = (point.y - y) / k;
      this.simulation?.alphaTarget(0.3).restart();
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    const gesture = this.gesture;
    if (gesture?.kind === 'node' && !gesture.moved && event.type === 'pointerup') {
      this.open(gesture.node);
    }
    if (this.pointers.size === 0) {
      this.releaseNode();
      this.gesture = null;
    }
  }

  private releaseNode(): void {
    if (this.gesture?.kind !== 'node') return;
    this.gesture.node.fx = null;
    this.gesture.node.fy = null;
    this.simulation?.alphaTarget(0);
  }

  private local(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
}

function endId(end: string | GraphNode): string {
  return typeof end === 'string' ? end : end.id;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y) || 1;
}
