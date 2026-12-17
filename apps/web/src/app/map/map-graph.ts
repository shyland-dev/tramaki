import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  ButtonComponent,
  CheckboxComponent,
  IconButtonComponent,
  IconComponent,
  PopoverComponent,
  PopoverDirective,
  RadioComponent,
  RadioGroupComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { WorkspaceIndex } from '@tramaki/shared';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
} from 'd3-force';
import {
  buildMapGraph,
  GRAPH_GROUPINGS,
  type GraphGrouping,
  type GraphLink,
  type GraphNode,
  type GraphTopic,
  OTHER_TOPIC,
  shapePath,
  topicCenters,
  wrapTitle,
} from './map-graph-data';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { GraphPainter, type HubLabel } from './map-graph-canvas';
import { storeAnimation, storedAnimation } from './map-animation';

const GROUPING_KEY = 'tramaki.map-colors';
/** Sem animação, o layout é calculado em fatias deste tamanho (ms): a tela segue respondendo. */
const SETTLE_SLICE = 12;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
/** Até quantos pixels de movimento um toque no nó ainda conta como clique (abre a página). */
const CLICK_SLOP = 5;
/** Toque: o dedo acerta a página mais próxima até esta distância, em pixels. */
const TOUCH_REACH = 24;
/** Com o dedo na tela o grafo só é repintado a cada tanto (ms); no meio, a GPU desloca o desenho. */
const GESTURE_REPAINT = 120;
/** Espaço livre em volta do grafo ao enquadrar, em pixels; em cima ficam os botões. */
const PAD = { x: 40, top: 84, bottom: 24 };

type Gesture =
  | { kind: 'pan'; x: number; y: number; travel: number; node: GraphNode | undefined }
  | { kind: 'node'; node: GraphNode; startX: number; startY: number; moved: boolean }
  | { kind: 'pinch'; distance: number; zoom: number };

/**
 * Grafo do Mapa (#161, ADR 0017): páginas como nós (cor e forma do assunto, anel = publicada) e
 * citações [[ ]] como arestas; a hierarquia (mãe → subpágina) entra tracejada. Cada assunto fica num
 * grupo, e a legenda destaca um deles. Layout do d3-force desenhado em Canvas, num chunk lazy (@defer na tela do
 * Mapa). Zoom com roda ou pinça, arrastar o fundo move a vista e um clique (ou Enter) abre a página.
 * Com o mouse, arrastar um nó o reposiciona. No toque, o primeiro toque mostra qual é a página e o
 * segundo abre: sem cursor, não havia como saber o nome de um ponto antes de sair da tela.
 * Parado por padrão: o layout é calculado antes e desenhado uma vez só, para não gastar o
 * celular. Quem quiser ver o grafo se mexer liga a animação no painel "Cores por".
 */
@Component({
  selector: 'app-map-graph',
  imports: [
    RouterLink,
    ButtonComponent,
    CheckboxComponent,
    IconButtonComponent,
    IconComponent,
    PopoverComponent,
    PopoverDirective,
    RadioComponent,
    RadioGroupComponent,
    TooltipDirective,
  ],
  templateUrl: './map-graph.html',
  styleUrl: './map-graph.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class MapGraph {
  protected readonly i18n = inject(I18n);
  readonly index = input.required<WorkspaceIndex>();
  readonly workspaceSlug = input.required<string>();
  readonly withHierarchy = input(true);

  private readonly router = inject(Router);
  private readonly userId = inject(AuthService).user()?.id;
  private readonly frameBox = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  protected readonly graph = computed(() =>
    buildMapGraph(this.index(), this.withHierarchy(), this.grouping()),
  );
  /** O que a cor representa; a escolha fica no aparelho. */
  protected readonly groupings = GRAPH_GROUPINGS;
  protected readonly grouping = signal(storedGrouping());
  /** Desligada por padrão; a escolha é de cada pessoa, em cada aparelho. */
  protected readonly animated = signal(storedAnimation(this.userId));
  /** Sem animação: calculando o primeiro layout, com o desenho ainda escondido. */
  protected readonly settling = signal(false);
  /** Sobe quando as posições mudam (com animação, a cada tick do d3-force): pede outro desenho. */
  private readonly frame = signal(0);
  private readonly view = signal({ x: 0, y: 0, k: 1 });
  protected readonly hovered = signal<string | null>(null);
  /** Página com o foco do teclado ou do leitor de tela. */
  protected readonly focused = signal<string | null>(null);
  /** Página escolhida com um toque: aparece no cartão, com o botão de abrir. */
  protected readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(
    () => this.graph().nodes.find((node) => node.id === this.selectedId()) ?? null,
  );
  protected readonly active = computed(
    () => this.hovered() ?? this.focused() ?? this.selected()?.id ?? null,
  );
  /** Assunto destacado pela legenda. */
  protected readonly topicId = signal<string | null>(null);
  protected readonly focusedTopic = computed(
    () => this.graph().topics.find((topic) => topic.id === this.topicId())?.id ?? null,
  );
  protected readonly anyPublished = computed(() => this.graph().nodes.some((n) => n.published));
  protected readonly expanded = signal(false);
  private readonly width = signal(0);
  /** Sobe quando o tema muda: as cores do desenho são lidas de novo. */
  private readonly theme = signal(0);
  /** Letra dos títulos, em pixels (muda com o tamanho da tela). */
  private readonly letter = signal(12);
  private readonly line = computed(() => this.letter() * 1.25);
  /**
   * Títulos dos assuntos numa camada por cima de tudo: acima do grupo (a raiz, embaixo dela), para
   * nenhum ponto cobrir o nome.
   */
  private readonly hubLabels = computed<HubLabel[]>(() => {
    this.frame();
    const { x, y, k } = this.view();
    const { nodes } = this.graph();
    const width = this.width();
    const line = this.line();
    const labels = nodes
      .filter((node) => node.hub)
      .map((node) => {
        const group = node.topicId ? nodes.filter((item) => item.topicId === node.topicId) : [node];
        const xs = group.map((item) => item.x ?? 0);
        const tops = group.map((item) => (item.y ?? 0) - this.radius(item));
        const lines = wrapTitle(node.title);
        const top = node.topicId
          ? Math.min(...tops) * k + y - 6 - line * (lines.length - 1)
          : ((node.y ?? 0) + this.radius(node)) * k + y + line;
        const middle = ((Math.min(...xs) + Math.max(...xs)) / 2) * k + x;
        const half = Math.max(...lines.map((text) => text.length)) * this.letter() * 0.33 + 4;
        // Perto da borda o título entra para dentro da tela; fora dela, acompanha o grupo.
        const inside = middle > 0 && middle < width && width > half * 2;
        return {
          id: node.id,
          x: inside ? clamp(middle, half, width - half) : middle,
          y: top,
          lines,
          dim: this.dimmed(node),
          half,
        };
      });
    // Numa área pequena, nomes que se cobrem não dão para ler: fica o primeiro, e a legenda tem todos.
    const placed: typeof labels = [];
    for (const label of labels
      .filter((item) => !item.dim)
      .concat(labels.filter((item) => item.dim)))
      if (!placed.some((other) => overlaps(label, other, line))) placed.push(label);
    return placed;
  });
  protected readonly shapePath = shapePath;
  /** Vizinhos do nó sob o cursor (ou com foco): eles e as arestas deles ficam em destaque. */
  private readonly neighbors = computed(() => {
    const id = this.active();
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
  private readonly showLabels = computed(
    () => this.graph().nodes.length <= 40 || this.view().k >= 1.8,
  );

  private readonly hits = viewChild.required<ElementRef<HTMLElement>>('hits');
  private painter: GraphPainter | null = null;
  private paintRequest = 0;
  /** Vista do último desenho e quando ele foi feito. */
  private painted = { x: 0, y: 0, k: 1, at: 0 };
  private placeTimer: ReturnType<typeof setTimeout> | undefined;
  private simulation: Simulation<GraphNode, GraphLink> | null = null;
  /** Páginas do último desenho, com as posições. */
  private drawn = new Map<string, GraphNode>();
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  /** Enquadra sozinho enquanto o layout assenta, até a pessoa mexer no zoom ou arrastar. */
  private autoFit = true;
  private rearrange: (aspect: number) => void = () => undefined;

  constructor() {
    effect((onCleanup) => {
      const { nodes, links, topics } = this.graph();
      this.autoFit = true;
      const box = this.hits().nativeElement.getBoundingClientRect();
      const aspect = box.height ? box.width / box.height : 1;
      let centers = topicCenters(topics, aspect);
      const grouped = topics.length > 1;
      const centerOf = (node: GraphNode) => centers.get(node.topicId ?? '') ?? { x: 0, y: 0 };
      // Sem animação, uma atualização (SSE, cores) parte do desenho que já está na tela: ele continua
      // visível até o novo layout ficar pronto.
      const before = untracked(this.animated) ? new Map<string, GraphNode>() : this.drawn;
      this.drawn = new Map(nodes.map((node) => [node.id, node]));
      // Começa já perto do lugar: assenta mais rápido e os grupos não se cruzam.
      nodes.forEach((node, i) => {
        const last = before.get(node.id);
        if (last) {
          node.x = last.x;
          node.y = last.y;
          return;
        }
        const { x, y } = centerOf(node);
        node.x = x + Math.cos(i * 2.4) * 40;
        node.y = y + Math.sin(i * 2.4) * 40;
      });
      const simulation = forceSimulation(nodes)
        .force(
          'link',
          forceLink<GraphNode, GraphLink>(links)
            .id((node) => node.id)
            .distance((link) => (grouped ? 55 : link.kind === 'parent' ? 50 : 80))
            // Ligação entre assuntos quase não puxa: senão os grupos viram um bolo só.
            .strength((link) =>
              grouped && !link.topicId ? 0.005 : link.kind === 'parent' ? 0.6 : 0.3,
            ),
        )
        .force(
          'charge',
          forceManyBody()
            .strength(-220)
            .distanceMax(grouped ? 260 : Infinity),
        )
        .force(
          'collide',
          forceCollide<GraphNode>((node) => this.radius(node) + 6),
        )
        .on('tick', () => {
          this.frame.update((n) => n + 1);
          // Acompanha o layout enquanto ele assenta (o enquadramento de um tick só ficava torto
          // quando os nós ainda se espalhavam depois dele).
          if (this.autoFit && simulation.alpha() < 0.5) this.fitView();
        });
      if (grouped)
        simulation
          .force('x', forceX<GraphNode>((node) => centerOf(node).x).strength(0.3))
          .force('y', forceY<GraphNode>((node) => centerOf(node).y).strength(0.3));
      else simulation.force('center', forceCenter(0, 0));
      this.simulation = simulation;
      if (!untracked(this.animated)) this.settle(!before.size);
      // A área mudou de formato (janela, giro do aparelho, tela cheia): os grupos se espalham de novo.
      let arranged = aspect;
      this.rearrange = (next) => {
        if (!grouped || Math.abs(Math.log(next / arranged)) < 0.25) return;
        arranged = next;
        centers = topicCenters(topics, next);
        simulation
          .force('x', forceX<GraphNode>((node) => centerOf(node).x).strength(0.3))
          .force('y', forceY<GraphNode>((node) => centerOf(node).y).strength(0.3))
          .alpha(0.6);
        this.run();
      };
      onCleanup(() => this.halt());
    });
    // Qualquer mudança no que aparece pede um desenho, no máximo um por quadro.
    effect(() => {
      this.frame();
      this.theme();
      this.graph();
      this.view();
      this.line();
      this.hubLabels();
      this.neighbors();
      this.focusedTopic();
      this.selectedId();
      this.settling();
      this.paintRequest ||= requestAnimationFrame(() => this.nextFrame());
    });
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      this.halt();
      cancelAnimationFrame(this.paintRequest);
      clearTimeout(this.placeTimer);
    });
    // Girar o aparelho, abrir em tela cheia ou mostrar o cartão muda a área: enquadra de novo.
    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      this.painter = new GraphPainter(canvas);
      const observer = new ResizeObserver(() => {
        const { width, height } = this.hits().nativeElement.getBoundingClientRect();
        this.painter?.resize(width, height);
        this.width.set(width);
        if (this.autoFit && width && height) this.rearrange(width / height);
        this.letter.set(parseFloat(getComputedStyle(canvas).fontSize) || 12);
        if (this.autoFit) this.fitView();
        // Mudar o tamanho apaga o bitmap: desenha já, para não piscar.
        this.paint();
      });
      observer.observe(canvas);
      // Fora do template: mover o dedo não precisa verificar a tela inteira a cada evento.
      const onMove = (event: PointerEvent) => this.onPointerMove(event);
      const onWheel = (event: WheelEvent) => this.onWheel(event);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      const recolor = () => {
        this.painter?.resetColors();
        this.theme.update((n) => n + 1);
      };
      const themes = new MutationObserver(recolor);
      themes.observe(document.documentElement, { attributeFilter: ['data-theme', 'class'] });
      destroyRef.onDestroy(() => {
        observer.disconnect();
        themes.disconnect();
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('wheel', onWheel);
      });
    });
  }

  // ---- Desenho ----

  /**
   * Um quadro. Durante um gesto de mover ou de pinça, desloca e escala o desenho que já existe (a GPU
   * faz isso sem repintar nada) e repinta de tempos em tempos, para preencher as bordas.
   */
  private nextFrame(): void {
    const moving = this.gesture?.kind === 'pan' || this.gesture?.kind === 'pinch';
    if (!moving || performance.now() - this.painted.at > GESTURE_REPAINT) {
      this.paint();
      return;
    }
    this.paintRequest = 0;
    const { x, y, k } = this.view();
    const scale = k / this.painted.k;
    const [left, top] = [x - this.painted.x * scale, y - this.painted.y * scale];
    this.canvas().nativeElement.style.transform = `matrix(${scale}, 0, 0, ${scale}, ${left}, ${top})`;
  }

  private paint(): void {
    cancelAnimationFrame(this.paintRequest);
    this.paintRequest = 0;
    if (!this.painter) return;
    this.painted = { ...untracked(this.view), at: performance.now() };
    this.canvas().nativeElement.style.transform = '';
    untracked(() => {
      if (this.settling()) {
        this.painter?.clear();
        return;
      }
      const { nodes, links } = this.graph();
      const marked = new Set([this.hovered(), this.focused(), this.selectedId()]);
      this.painter?.paint({
        nodes,
        links,
        view: this.view(),
        hubLabels: this.hubLabels(),
        line: this.line(),
        radius: (node) => this.radius(node),
        dimmed: (node) => this.dimmed(node),
        label: (node) => (this.labeled(node) ? this.label(node) : null),
        marked: (node) => marked.has(node.id),
        linkActive: (link) => this.linkActive(link),
        linkDimmed: (link) => this.linkDimmed(link),
      });
    });
    // Os links invisíveis só vão para o lugar quando a vista para: durante o gesto custaria caro.
    clearTimeout(this.placeTimer);
    this.placeTimer = setTimeout(() => this.place(), 150);
  }

  /** Põe o link de cada página em cima do ponto dela, para o foco e o leitor de tela. */
  private place(): void {
    const { x, y, k } = this.view();
    const { nodes } = this.graph();
    const links = this.hits().nativeElement.children;
    nodes.forEach((node, i) => {
      const link = links[i] as HTMLElement | undefined;
      if (!link) return;
      const r = this.radius(node) * k;
      link.style.inlineSize = link.style.blockSize = `${r * 2}px`;
      link.style.transform = `translate(${(node.x ?? 0) * k + x - r}px, ${(node.y ?? 0) * k + y - r}px)`;
    });
  }

  protected radius(node: GraphNode): number {
    return node.hub ? 20 : 6 + Math.min(node.degree, 8) * 1;
  }

  private label(node: GraphNode): string {
    return node.title.length > 28 ? `${node.title.slice(0, 27)}…` : node.title;
  }

  protected dimmed(node: GraphNode): boolean {
    const set = this.neighbors();
    if (set) return !set.has(node.id);
    const topic = this.focusedTopic();
    return !!topic && node.topicId !== topic;
  }

  private linkDimmed(link: GraphLink): boolean {
    if (this.active()) return !this.linkActive(link);
    const topic = this.focusedTopic();
    return !!topic && link.topicId !== topic;
  }

  /** Título da página: de perto ou em destaque. Os dos assuntos têm camada própria (hubLabels). */
  private labeled(node: GraphNode): boolean {
    if (node.hub) return false;
    if (this.neighbors()?.has(node.id)) return true;
    const topic = this.focusedTopic();
    if (topic) return node.topicId === topic;
    return this.showLabels();
  }

  protected topicName(topic: GraphTopic | undefined): string {
    if (!topic) return '';
    return topic.id === OTHER_TOPIC ? this.i18n.t().map.otherTopic : topic.name;
  }

  protected topicNameOf(node: GraphNode): string {
    return this.topicName(this.graph().topics.find((topic) => topic.id === node.topicId));
  }

  /** Legenda: destaca o assunto e aproxima dele; de novo, volta a mostrar tudo. */
  protected toggleTopic(topic: GraphTopic): void {
    this.selectedId.set(null);
    this.topicId.set(this.focusedTopic() === topic.id ? null : topic.id);
    this.fit();
  }

  protected setGrouping(value: unknown): void {
    const grouping = value as GraphGrouping;
    this.topicId.set(null);
    this.grouping.set(grouping);
    try {
      localStorage.setItem(GROUPING_KEY, grouping);
    } catch {
      // Sem localStorage (modo privado restrito): vale só nesta tela.
    }
  }

  // ---- Animação ----

  protected setAnimated(value: boolean): void {
    this.animated.set(value);
    storeAnimation(this.userId, value);
    // Ligar já mostra o grafo se mexendo; desligar no meio termina o layout de uma vez.
    if (value) this.simulation?.alpha(0.6);
    this.run();
  }

  /** Leva o layout até o fim: à vista, com animação, ou calculado antes de desenhar. */
  private run(): void {
    if (!this.animated()) {
      this.settle();
      return;
    }
    this.halt();
    this.simulation?.restart();
  }

  private halt(): void {
    clearTimeout(this.settleTimer);
    this.settling.set(false);
    this.simulation?.stop();
  }

  /** Calcula o layout inteiro em fatias curtas e só então desenha, uma vez. */
  private settle(hide = this.settling()): void {
    this.halt();
    const simulation = this.simulation;
    if (!simulation) return;
    this.settling.set(hide);
    const slice = () => {
      const end = performance.now() + SETTLE_SLICE;
      while (simulation.alpha() >= simulation.alphaMin()) {
        simulation.tick();
        if (performance.now() >= end) {
          this.settleTimer = setTimeout(slice);
          return;
        }
      }
      this.settling.set(false);
      this.frame.update((n) => n + 1);
      if (this.autoFit) this.fitView();
    };
    this.settleTimer = setTimeout(slice);
  }

  // ---- Tela cheia ----

  protected toggleExpanded(): void {
    this.expanded.update((value) => !value);
    this.autoFit = true;
  }

  /** Com o painel das cores aberto, o Esc fecha só ele. */
  protected onEscape(event: Event): void {
    const inPanel = event.target instanceof Element && !!event.target.closest('[popover]');
    if (this.expanded() && !inPanel) this.toggleExpanded();
  }

  /** Em tela cheia o Tab dá a volta aqui dentro, sem ir para o que está coberto. */
  protected onTab(event: Event): void {
    if (!this.expanded()) return;
    const items = this.frameBox().nativeElement.querySelectorAll<HTMLElement | SVGElement>(
      'a[href], button, [tabindex="0"]',
    );
    const [first, last] = [items[0], items[items.length - 1]];
    const back = (event as KeyboardEvent).shiftKey;
    if (document.activeElement !== (back ? first : last)) return;
    event.preventDefault();
    (back ? last : first)?.focus();
  }

  private linkActive(link: GraphLink): boolean {
    const id = this.active();
    return !!id && (endId(link.source) === id || endId(link.target) === id);
  }

  protected open(node: GraphNode): void {
    void this.router.navigate(['/w', this.workspaceSlug(), 'p', node.id]);
  }

  // ---- Zoom ----

  protected zoomBy(factor: number, center?: { x: number; y: number }): void {
    this.autoFit = false;
    const rect = this.hits().nativeElement.getBoundingClientRect();
    const cx = center?.x ?? rect.width / 2;
    const cy = center?.y ?? rect.height / 2;
    this.view.update(({ x, y, k }) => {
      const next = clamp(k * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = next / k;
      return { x: cx - (cx - x) * ratio, y: cy - (cy - y) * ratio, k: next };
    });
  }

  /** Enquadra o grafo (ou o assunto em destaque) e volta a acompanhar o tamanho da tela. */
  protected fit(): void {
    this.autoFit = true;
    this.fitView();
  }

  private fitView(): void {
    const { nodes: all } = untracked(this.graph);
    const topic = untracked(this.focusedTopic);
    const nodes = topic ? all.filter((node) => node.topicId === topic) : all;
    const rect = this.hits().nativeElement.getBoundingClientRect();
    this.width.set(rect.width);
    if (!nodes.length || !rect.width || !rect.height) return;
    const xs = nodes.map((node) => node.x ?? 0);
    const ys = nodes.map((node) => node.y ?? 0);
    const [minX, maxX, minY, maxY] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    // Área baixa (celular deitado): menos folga em cima, para o desenho crescer.
    const top = clamp(rect.height * 0.2, 44, PAD.top);
    const width = Math.max(rect.width - PAD.x * 2, 1);
    const height = Math.max(rect.height - top - PAD.bottom, 1);
    const k = clamp(
      Math.min(width / Math.max(maxX - minX, 1), height / Math.max(maxY - minY, 1)),
      MIN_ZOOM,
      topic ? 1.8 : 1.6,
    );
    this.view.set({
      x: rect.width / 2 - ((minX + maxX) / 2) * k,
      y: top + height / 2 - ((minY + maxY) / 2) * k,
      k,
    });
  }

  private onWheel(event: WheelEvent): void {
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
    if (event.pointerType === 'touch') {
      // O dedo sempre move a vista: com muitas páginas, quase todo arraste começaria num nó.
      this.gesture = { kind: 'pan', ...point, travel: 0, node: this.nearest(point) };
      return;
    }
    const node = this.nearest(point, 2);
    this.gesture = node
      ? { kind: 'node', node, startX: point.x, startY: point.y, moved: false }
      : { kind: 'pan', ...point, travel: 0, node: undefined };
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) {
      // O toque não passa por cima: nele quem destaca é a seleção.
      if (event.pointerType !== 'touch')
        this.hovered.set(this.nearest(this.local(event), 2)?.id ?? null);
      return;
    }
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
      gesture.travel += Math.hypot(point.x - gesture.x, point.y - gesture.y);
      // Tremor do dedo num toque não conta como arraste.
      if (gesture.travel <= CLICK_SLOP) return;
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
      const at = { x: (point.x - x) / k, y: (point.y - y) / k };
      if (this.animated()) {
        gesture.node.fx = at.x;
        gesture.node.fy = at.y;
        this.simulation?.alphaTarget(0.3).restart();
      } else {
        // Sem animação só a página arrastada se move.
        gesture.node.x = at.x;
        gesture.node.y = at.y;
        this.frame.update((n) => n + 1);
      }
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    const gesture = this.gesture;
    if (gesture?.kind === 'node' && !gesture.moved && event.type === 'pointerup') {
      this.open(gesture.node);
    }
    if (gesture?.kind === 'pan' && gesture.travel <= CLICK_SLOP && event.type === 'pointerup') {
      const { node } = gesture;
      if (node && node.id === this.selectedId()) this.open(node);
      else this.selectedId.set(node?.id ?? null);
    }
    if (this.pointers.size === 0) {
      this.releaseNode();
      this.gesture = null;
      // O gesto acabou: desenha nítido no lugar final.
      this.paint();
    }
  }

  /** Página mais perto do ponto, se houver alguma ao alcance (em pixels). */
  private nearest(point: { x: number; y: number }, touch = TOUCH_REACH): GraphNode | undefined {
    const { x, y, k } = this.view();
    let best: GraphNode | undefined;
    let reach = Infinity;
    for (const node of this.graph().nodes) {
      const gap = distance(point, { x: (node.x ?? 0) * k + x, y: (node.y ?? 0) * k + y });
      if (gap < reach && gap <= Math.max(touch, this.radius(node) * k + 2)) {
        best = node;
        reach = gap;
      }
    }
    return best;
  }

  private releaseNode(): void {
    if (this.gesture?.kind !== 'node') return;
    this.gesture.node.fx = null;
    this.gesture.node.fy = null;
    this.simulation?.alphaTarget(0);
  }

  private local(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.hits().nativeElement.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
}

function storedGrouping(): GraphGrouping {
  try {
    const value = localStorage.getItem(GROUPING_KEY);
    return GRAPH_GROUPINGS.find((item) => item === value) ?? 'topic';
  } catch {
    return 'topic';
  }
}

/** Títulos centrados em x, com a primeira linha em y. */
function overlaps(a: HubLabel, b: HubLabel, line: number): boolean {
  return (
    Math.abs(a.x - b.x) < a.half + b.half &&
    a.y < b.y + line * b.lines.length &&
    b.y < a.y + line * a.lines.length
  );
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
