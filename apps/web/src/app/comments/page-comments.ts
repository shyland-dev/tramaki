import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  TemplateRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  ButtonComponent,
  DialogService,
  DrawerComponent,
  DrawerService,
  EmptyStateComponent,
  IconButtonComponent,
  IconComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import type { Editor } from '@tiptap/core';
import {
  anchorOf,
  MAX_COMMENT_BODY,
  quoteText,
  type CommentAnchor,
  type CommentThread,
  type PageComment,
  type SpacePerson,
} from '@tramaki/shared';
import { TextPositions } from '@tramaki/shared/editor';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { MentionInput } from '../workspaces/mention-input';
import { MentionText } from '../workspaces/mention-text';
import { WikiService } from '../workspaces/wiki.service';
import { locateThreads, type CommentLayer, type CommentMark } from './comment-layer';

/** Espera a digitação parar antes de procurar os trechos de novo. */
const LOCATE_MS = 400;
/** Espera a seleção parar de mudar antes de mostrar o botão. */
const SELECT_MS = 250;
const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

/** Botão perto da seleção: lugar na janela, em %. */
interface SelectionButton {
  anchor: CommentAnchor;
  top: number;
  left: number;
  above: boolean;
}

// Comentários da página (ADR 0036): o botão do cabeçalho com o painel, o botão que aparece ao selecionar um
// texto e o realce dos trechos. Serve para o rascunho, ao vivo ou não, e para o Publicado.
@Component({
  selector: 'app-page-comments',
  imports: [
    ButtonComponent,
    DrawerComponent,
    EmptyStateComponent,
    IconButtonComponent,
    IconComponent,
    MentionInput,
    MentionText,
    TooltipDirective,
  ],
  templateUrl: './page-comments.html',
  styleUrl: './page-comments.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:selectionchange)': 'onSelection()',
    '(document:scroll.capture)': 'onSelection()',
    '(document:keydown)': 'onKeydown($event)',
    '(document:pointerup)': 'onPointerUp($event)',
  },
})
export class PageComments {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly auth = inject(AuthService);
  private readonly drawers = inject(DrawerService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  private readonly router = inject(Router);

  readonly pageId = input.required<string>();
  readonly spaceId = input.required<string>();
  /** Editor com o texto na tela; null enquanto carrega ou com a autoria aberta. */
  readonly editor = input.required<Editor | null>();
  readonly layer = input.required<CommentLayer>();
  /** Mostrar um trecho: a tela volta para o texto se outra visão estiver aberta. */
  readonly reveal = output();

  protected readonly maxBody = MAX_COMMENT_BODY;
  protected readonly quote = quoteText;
  protected readonly threads = signal<CommentThread[]>([]);
  protected readonly people = signal<SpacePerson[]>([]);
  private readonly marks = signal<CommentMark[]>([]);
  protected readonly selection = signal<SelectionButton | null>(null);
  /** Trecho do comentário que está sendo escrito; null = a página inteira. */
  protected readonly anchor = signal<CommentAnchor | null>(null);
  protected readonly body = signal('');
  protected readonly answer = signal('');
  /** Conversa com o campo de resposta aberto. */
  protected readonly replying = signal<string | null>(null);
  /** Conversa em destaque no texto e no painel. */
  protected readonly focused = signal<string | null>(null);
  protected readonly showResolved = signal(false);
  protected readonly sending = signal(false);

  protected readonly open = computed(() => {
    const order = new Map(this.marks().map((mark, index) => [mark.id, index]));
    const place = (thread: CommentThread) => order.get(thread.id) ?? Infinity;
    return this.threads()
      .filter((thread) => !thread.resolved)
      .sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
  });
  protected readonly resolved = computed(() => this.threads().filter((thread) => thread.resolved));
  protected readonly shown = computed(() =>
    this.showResolved() ? [...this.open(), ...this.resolved()] : this.open(),
  );

  private readonly panel = viewChild.required<TemplateRef<ShyOverlayContext>>('panel');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly floating = viewChild<ElementRef<HTMLElement>>('floating');
  /** Largura do botão da última vez que apareceu, para ele não sair da tela. */
  private floatingWidth = 160;
  private ref: ShyOverlayRef<unknown> | null = null;
  private locateTimer: ReturnType<typeof setTimeout> | undefined;
  private selectTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      this.current.changes.comments(); // ao vivo (#162)
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId));
    });
    effect(() => {
      const layer = this.layer();
      const t = this.i18n.t().comments;
      layer.pick = (id) => this.openThread(id);
      layer.label = t.pin;
    });
    effect((onCleanup) => {
      const editor = this.editor();
      if (!editor) return;
      const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
        if (!transaction.docChanged) return;
        clearTimeout(this.locateTimer);
        this.locateTimer = setTimeout(() => this.locate(), LOCATE_MS);
      };
      editor.on('transaction', changed);
      onCleanup(() => editor.off('transaction', changed));
    });
    effect(() => {
      this.editor();
      this.threads();
      this.focused();
      this.i18n.t();
      untracked(() => this.locate());
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.locateTimer);
      clearTimeout(this.selectTimer);
      void this.ref?.close();
    });
  }

  protected isMine(comment: PageComment): boolean {
    return !!comment.author.id && comment.author.id === this.auth.user()?.id;
  }

  protected when(iso: string): string {
    return this.i18n.date(iso, DATE_TIME);
  }

  /** O trecho desta conversa está no texto da tela? Sem texto na tela, não dá para saber. */
  protected lost(thread: CommentThread): boolean {
    return (
      !!this.editor() &&
      !!thread.anchor &&
      !thread.resolved &&
      !this.marks().some((mark) => mark.id === thread.id)
    );
  }

  private readonly measureFloating = effect(() => {
    const width = this.floating()?.nativeElement.offsetWidth;
    if (width) this.floatingWidth = width;
  });

  /** Onde o mouse soltou a última seleção: o botão aparece ali. */
  private pointer: { x: number; y: number; at: number } | null = null;

  protected onPointerUp(event: PointerEvent): void {
    this.pointer =
      event.pointerType === 'mouse'
        ? { x: event.clientX, y: event.clientY, at: performance.now() }
        : null;
  }

  /** Seleção ou rolagem: some e volta no lugar certo quando parar. */
  protected onSelection(): void {
    this.selection.set(null);
    clearTimeout(this.selectTimer);
    this.selectTimer = setTimeout(() => this.selection.set(this.readSelection()), SELECT_MS);
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Seleção pelo teclado: o botão segue o cursor de texto, não o último clique.
    this.pointer = null;
    if (!event.ctrlKey && !event.metaKey) return;
    if (!event.altKey || event.code !== 'KeyM' || this.ref) return;
    event.preventDefault();
    this.compose();
  }

  /** Abre o painel com o trecho selecionado já no campo. */
  protected compose(): void {
    this.anchor.set((this.selection() ?? this.readSelection())?.anchor ?? null);
    this.focused.set(null);
    this.openPanel();
    setTimeout(() => document.getElementById('comment-new')?.focus());
  }

  protected openPanel(): void {
    this.selection.set(null);
    const workspaceId = this.current.id();
    if (workspaceId)
      void this.wiki
        .spacePeople(workspaceId, this.spaceId())
        .then((people) => this.people.set(people.data ?? []));
    if (this.ref) return;
    const ref = this.drawers.open(this.panel(), { side: 'end', dragToClose: true });
    this.ref = ref;
    void ref.closed.then(() => (this.ref = null));
  }

  private openThread(id: string): void {
    const thread = this.threads().find((item) => item.id === id);
    if (!thread) {
      this.snackbar.show(this.i18n.t().comments.gone, { intent: 'info' });
      return;
    }
    if (thread.resolved) this.showResolved.set(true);
    this.anchor.set(null);
    this.focused.set(id);
    this.openPanel();
    setTimeout(() => {
      const card = this.list()?.nativeElement.querySelector<HTMLElement>(`[data-thread="${id}"]`);
      card?.scrollIntoView({ block: 'nearest' });
      card?.focus({ preventScroll: true });
    });
  }

  protected toggleReply(id: string): void {
    this.answer.set('');
    this.replying.update((current) => (current === id ? null : id));
    if (this.replying()) setTimeout(() => document.getElementById('comment-reply')?.focus());
  }

  /** Fecha o painel e leva ao trecho no texto. */
  protected async goTo(id: string): Promise<void> {
    this.focused.set(id);
    const ref = this.ref;
    void ref?.close();
    await ref?.closed;
    this.reveal.emit();
    // O texto pode estar sendo montado de novo (saindo da autoria).
    for (let tries = 0; tries < 20; tries++) {
      const pin = this.editor()?.view.dom.querySelector<HTMLElement>(`[data-thread="${id}"]`);
      if (pin?.offsetParent) {
        pin.scrollIntoView({ block: 'center' });
        pin.focus({ preventScroll: true });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  protected async send(): Promise<void> {
    const body = this.body().trim();
    const done = await this.run((workspaceId, pageId) =>
      this.wiki.comment(workspaceId, pageId, { body, anchor: this.anchor() }),
    );
    if (!done) return;
    this.body.set('');
    this.anchor.set(null);
    this.focused.set(done.id);
  }

  protected async reply(thread: CommentThread): Promise<void> {
    const body = this.answer().trim();
    const done = await this.run((workspaceId, pageId) =>
      this.wiki.replyComment(workspaceId, pageId, thread.id, body),
    );
    if (done) this.toggleReply(thread.id);
  }

  protected async resolve(thread: CommentThread): Promise<void> {
    const resolved = !thread.resolved;
    const done = await this.run((workspaceId, pageId) =>
      this.wiki.resolveComment(workspaceId, pageId, thread.id, resolved),
    );
    if (done && this.replying() === thread.id) this.replying.set(null);
  }

  protected canRemove(comment: PageComment): boolean {
    return this.isMine(comment) || this.current.can('workspace:manage');
  }

  protected async remove(comment: PageComment): Promise<void> {
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.comments.removeTitle,
      message: t.comments.removeMessage,
      confirmLabel: t.comments.remove,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    const workspaceId = this.current.id();
    if (!confirmed || !workspaceId) return;
    const pageId = this.pageId();
    const result = await this.wiki.deleteComment(workspaceId, pageId, comment.id);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    await this.load(workspaceId, pageId);
  }

  /** Envia e troca a conversa na lista pela que o server devolveu. */
  private async run(
    call: (
      workspaceId: string,
      pageId: string,
    ) => Promise<{ data?: CommentThread; error?: string }>,
  ): Promise<CommentThread | null> {
    const workspaceId = this.current.id();
    if (!workspaceId || this.sending()) return null;
    this.sending.set(true);
    const { data, error } = await call(workspaceId, this.pageId());
    this.sending.set(false);
    if (!data) {
      this.snackbar.show(error ?? '', { intent: 'danger' });
      return null;
    }
    this.threads.update((threads) =>
      threads.some((thread) => thread.id === data.id)
        ? threads.map((thread) => (thread.id === data.id ? data : thread))
        : [...threads, data],
    );
    return data;
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    const result = await this.wiki.comments(workspaceId, pageId);
    if (pageId !== this.pageId()) return;
    // Sem rede ou sem acesso: o texto continua sem os comentários.
    if (result.data) this.threads.set(result.data);
    const asked = this.query()?.get('comment');
    if (!asked || !result.data) return;
    void this.router.navigate([], {
      queryParams: { comment: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.openThread(asked);
  }

  private locate(): void {
    const editor = this.editor();
    if (!editor || editor.isDestroyed) return;
    const marks = locateThreads(editor.state.doc, this.threads());
    this.marks.set(marks);
    this.layer().show(editor.view, marks, this.focused());
  }

  /** Trecho selecionado no documento, com o lugar do botão; null sem seleção. */
  private readSelection(): SelectionButton | null {
    const editor = this.editor();
    const selected = document.getSelection();
    if (this.ref || !editor || editor.isDestroyed || !selected?.rangeCount || selected.isCollapsed)
      return null;
    const range = selected.getRangeAt(0);
    const { view } = editor;
    if (!view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer))
      return null;
    const positions = new TextPositions(view.state.doc);
    const anchor = anchorOf(
      positions.text,
      positions.offsetAt(view.posAtDOM(range.startContainer, range.startOffset)),
      positions.offsetAt(view.posAtDOM(range.endContainer, range.endOffset, -1)),
    );
    if (!anchor) return null;
    const spot = this.spot(view);
    if (spot.bottom < 0 || spot.top > innerHeight) return null;
    const above = spot.bottom > innerHeight * 0.8;
    return {
      anchor,
      top: ((above ? spot.top : spot.bottom) / innerHeight) * 100,
      left: (this.inside(spot.x) / innerWidth) * 100,
      above,
    };
  }

  /** O centro do botão, perto do ponto e sem que ele saia da tela. */
  private inside(x: number): number {
    const half = this.floatingWidth / 2 + 8;
    return Math.min(Math.max(x, half), innerWidth - half);
  }

  /**
   * Onde a seleção terminou: a linha da ponta que se moveu e, com mouse, a coluna em que ele soltou.
   * Os retângulos da seleção não servem: numa tabela ou num bloco de código, o último ocupa a largura toda.
   */
  private spot(view: Editor['view']): { x: number; top: number; bottom: number } {
    // A altura é a da linha, para o botão não cobrir o fim do trecho.
    const caret = view.coordsAtPos(view.state.selection.head);
    const pointer = this.pointer;
    const x = pointer && performance.now() - pointer.at < 2_000 ? pointer.x : caret.left;
    return { x, top: caret.top, bottom: caret.bottom };
  }
}
