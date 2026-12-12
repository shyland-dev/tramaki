import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  TemplateRef,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Editor, type JSONContent } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
// Só tipos: trazem os comandos (toggleBold, setLink, insertTable...) para o ChainedCommands.
import type {} from '@tiptap/starter-kit';
import type {} from '@tiptap/extension-table';
import type {} from '@tiptap/extension-collaboration';
import {
  AlertComponent,
  ButtonComponent,
  DialogComponent,
  DialogService,
  DrawerComponent,
  DrawerService,
  IconButtonComponent,
  IconComponent,
  InputComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import {
  diffMarkdown,
  type DiffLine,
  type DocumentJson,
  type PageNode,
  type RevisionDiff,
  type RevisionSummary,
  type CollabSession,
  type SessionMessage,
  type Space,
} from '@tramaki/shared';
import {
  EMPTY_DOCUMENT,
  createEditorExtensions,
  editorExtensions,
  toMarkdown,
} from '@tramaki/shared/editor';
import type { SuggestionProps } from '@tiptap/suggestion';
import { TiptapEditorDirective } from 'ngx-tiptap';
import { ActivityFeed } from '../activity/activity-feed';
import { AuthService } from '../auth/auth.service';
import { RevisionDiffView } from '../revisions/revision-diff';
import { CurrentWorkspace } from './current-workspace';
import { LiveBar } from './live-bar';
import { LiveSession } from './live-session';
import { PageBacklinks } from './page-backlinks';
import { PageLinkMenu } from './page-link-menu';
import { matchPages, pageLinkExtension } from './page-links';
import { WikiService } from './wiki.service';

/** Botão de formatação da toolbar. `active` diz se a marca ou o bloco está na seleção. */
interface ToolbarAction {
  label: string;
  icon: string;
  run: (editor: Editor) => void;
  active?: (editor: Editor) => boolean;
}

const MARKS: ToolbarAction[] = [
  {
    label: 'Negrito (Ctrl+B)',
    icon: 'type-bold',
    run: (e) => e.chain().focus().toggleBold().run(),
    active: (e) => e.isActive('bold'),
  },
  {
    label: 'Itálico (Ctrl+I)',
    icon: 'type-italic',
    run: (e) => e.chain().focus().toggleItalic().run(),
    active: (e) => e.isActive('italic'),
  },
  {
    label: 'Tachado',
    icon: 'type-strikethrough',
    run: (e) => e.chain().focus().toggleStrike().run(),
    active: (e) => e.isActive('strike'),
  },
  {
    label: 'Código',
    icon: 'code',
    run: (e) => e.chain().focus().toggleCode().run(),
    active: (e) => e.isActive('code'),
  },
];

const BLOCKS: ToolbarAction[] = [
  ...([1, 2, 3] as const).map((level) => ({
    label: `Título ${level}`,
    icon: `type-h${level}`,
    run: (e: Editor) => e.chain().focus().toggleHeading({ level }).run(),
    active: (e: Editor) => e.isActive('heading', { level }),
  })),
  {
    label: 'Lista com marcadores',
    icon: 'list-ul',
    run: (e) => e.chain().focus().toggleBulletList().run(),
    active: (e) => e.isActive('bulletList'),
  },
  {
    label: 'Lista numerada',
    icon: 'list-ol',
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    active: (e) => e.isActive('orderedList'),
  },
  {
    label: 'Citação',
    icon: 'quote',
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    active: (e) => e.isActive('blockquote'),
  },
  {
    label: 'Bloco de código',
    icon: 'code-square',
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    active: (e) => e.isActive('codeBlock'),
  },
  {
    label: 'Linha divisória',
    icon: 'hr',
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
];

/** Revisões salvas por outras pessoas depois da que está aberta no editor. */
interface RemoteChange {
  /** Mais novas primeiro. */
  revisions: RevisionSummary[];
  /** Da revisão aberta até a mais recente: o que os outros mudaram. */
  diff: RevisionDiff;
  /** Versão nova × texto no editor, calculado quando a pessoa pede. */
  mine: DiffLine[] | null;
  /** true quando veio da tentativa de salvar (409); false quando a checagem periódica achou. */
  onSave: boolean;
}

/** Intervalo da checagem de revisões novas enquanto a página está aberta e visível. */
const REMOTE_CHECK_MS = 30_000;

/** Ações do menu "Tabela". `inTable`: só valem com o cursor dentro de uma tabela (inserir, só fora). */
interface TableAction {
  label: string;
  icon: string;
  inTable: boolean;
  run: (editor: Editor) => void;
}

const TABLE_ACTIONS: TableAction[] = [
  {
    label: 'Inserir tabela (3 × 3)',
    icon: 'table',
    inTable: false,
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    label: 'Adicionar linha acima',
    icon: 'arrow-bar-up',
    inTable: true,
    run: (e) => e.chain().focus().addRowBefore().run(),
  },
  {
    label: 'Adicionar linha abaixo',
    icon: 'arrow-bar-down',
    inTable: true,
    run: (e) => e.chain().focus().addRowAfter().run(),
  },
  {
    label: 'Adicionar coluna à esquerda',
    icon: 'arrow-bar-left',
    inTable: true,
    run: (e) => e.chain().focus().addColumnBefore().run(),
  },
  {
    label: 'Adicionar coluna à direita',
    icon: 'arrow-bar-right',
    inTable: true,
    run: (e) => e.chain().focus().addColumnAfter().run(),
  },
  {
    label: 'Excluir linha',
    icon: 'dash-square',
    inTable: true,
    run: (e) => e.chain().focus().deleteRow().run(),
  },
  {
    label: 'Excluir coluna',
    icon: 'dash-square',
    inTable: true,
    run: (e) => e.chain().focus().deleteColumn().run(),
  },
  {
    label: 'Primeira linha como cabeçalho (liga/desliga)',
    icon: 'layout-split',
    inTable: true,
    run: (e) => e.chain().focus().toggleHeaderRow().run(),
  },
  {
    label: 'Excluir tabela',
    icon: 'trash3',
    inTable: true,
    run: (e) => e.chain().focus().deleteTable().run(),
  },
];

/** Estado da lista aberta por `[[` (null = fechada). */
interface LinkSuggestion {
  query: string;
  items: PageNode[];
  active: number;
  command: (page: PageNode) => void;
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Editor do Staging de uma página (/w/:slug/p/:pageId). Salvar gera uma revisão imutável (origin=manual).
@Component({
  selector: 'app-page-editor',
  imports: [
    FormsModule,
    RouterLink,
    TiptapEditorDirective,
    RevisionDiffView,
    ActivityFeed,
    PageBacklinks,
    PageLinkMenu,
    LiveBar,
    DrawerComponent,
    AlertComponent,
    ButtonComponent,
    DialogComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './page-editor.html',
  styleUrl: './page-editor.css',
  // O conteúdo do editor é DOM do ProseMirror (sem os atributos de escopo do Angular);
  // por isso o CSS é global e todo seletor começa em `app-page-editor`.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class PageEditor {
  private readonly wiki = inject(WikiService);
  private readonly dialogs = inject(DialogService);
  private readonly drawers = inject(DrawerService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly current = inject(CurrentWorkspace);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();

  protected readonly marks = MARKS;
  protected readonly blocks = BLOCKS;
  protected readonly tableActions = TABLE_ACTIONS;
  protected readonly editor = signal<Editor | null>(null);
  protected readonly page = signal<PageNode | null>(null);
  protected readonly head = signal<RevisionSummary | null>(null);
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly remote = signal<RemoteChange | null>(null);
  protected readonly canWrite = computed(() => this.current.can('staging:write'));
  /** Sessão ao vivo em que o editor está conectado (null = modo de salvamento manual). */
  protected readonly live = signal<LiveSession | null>(null);
  /** Alguém abriu uma sessão enquanto havia texto não salvo aqui. */
  protected readonly sessionNotice = signal<CollabSession | null>(null);
  protected readonly startingLive = signal(false);
  protected readonly finalizing = signal(false);
  protected readonly status = computed(() => {
    const live = this.live();
    if (live) {
      const by = live.session.startedBy;
      return by ? `Sessão ao vivo aberta por ${this.personName(by)}` : 'Sessão ao vivo';
    }
    const head = this.head();
    if (!head) return 'Nenhuma revisão salva ainda';
    return `Revisão #${head.number} · ${this.authorName(head)} · ${this.when(head)}`;
  });
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Todas as páginas e spaces do workspace: títulos atuais dos links e sugestões do `[[`. */
  protected readonly allPages = signal<PageNode[]>([]);
  protected readonly spaces = signal<Space[]>([]);
  protected readonly backlinks = signal<PageNode[]>([]);
  protected readonly linkSuggestion = signal<LinkSuggestion | null>(null);
  private readonly linkMenu = viewChild<PageLinkMenu>('linkMenu');

  // Toda transação do editor incrementa a versão, para a toolbar recalcular os estados ativos.
  private readonly version = signal(0);
  private readonly linkDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('linkDialog');
  private readonly activityPanel =
    viewChild.required<TemplateRef<ShyOverlayContext>>('activityPanel');
  protected linkUrl = '';
  private linkRef: ShyOverlayRef<unknown> | null = null;
  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  constructor() {
    effect(() => {
      const workspaceId = this.workspaceId();
      const pageId = this.pageId();
      if (workspaceId) void this.load(workspaceId, pageId);
    });
    // Checa revisões novas de tempos em tempos e ao voltar para a aba.
    const timer = setInterval(() => void this.checkRemote(), REMOTE_CHECK_MS);
    const onVisible = () => void this.checkRemote();
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      this.editor()?.destroy();
      this.live()?.destroy();
    });
  }

  /** "você" para a própria pessoa; o nome para os outros. */
  protected authorName(revision: RevisionSummary): string {
    return revision.author ? this.personName(revision.author) : 'alguém';
  }

  protected personName(person: { id: string; name: string }): string {
    return person.id === this.auth.user()?.id ? 'você' : person.name;
  }

  protected when(revision: RevisionSummary): string {
    return dateFormat.format(new Date(revision.createdAt));
  }

  protected isActive(action: ToolbarAction): boolean {
    this.version();
    const editor = this.editor();
    return !!editor && !!action.active?.(editor);
  }

  /** Cursor dentro de uma tabela? */
  protected inTable(): boolean {
    this.version();
    return this.editor()?.isActive('table') ?? false;
  }

  protected runTable(action: TableAction): void {
    const editor = this.editor();
    if (editor && action.inTable === this.inTable()) action.run(editor);
  }

  protected can(check: 'undo' | 'redo'): boolean {
    this.version();
    const editor = this.editor();
    return !!editor && (check === 'undo' ? editor.can().undo() : editor.can().redo());
  }

  protected run(action: ToolbarAction): void {
    const editor = this.editor();
    if (editor) action.run(editor);
  }

  protected undo(): void {
    this.editor()?.chain().focus().undo().run();
  }

  protected redo(): void {
    this.editor()?.chain().focus().redo().run();
  }

  /** Painel lateral com quem fez o quê nesta página (e o diff de cada revisão). */
  protected openActivity(): void {
    this.drawers.open(this.activityPanel(), { side: 'end', dragToClose: true });
  }

  /** Botão da toolbar: escreve `[[` e a lista de páginas abre (quem não conhece o atalho também acha). */
  protected insertPageLink(): void {
    this.editor()?.chain().focus().insertContent('[[').run();
  }

  protected pickLink(page: PageNode): void {
    this.linkSuggestion()?.command(page);
  }

  protected openLink(): void {
    const editor = this.editor();
    if (!editor) return;
    this.linkUrl = (editor.getAttributes('link')['href'] as string | undefined) ?? '';
    this.linkRef = this.dialogs.open(this.linkDialog(), { ariaLabel: 'Link' });
  }

  protected applyLink(): void {
    const editor = this.editor();
    const url = this.linkUrl.trim();
    if (editor) {
      const chain = editor.chain().focus().extendMarkRange('link');
      if (url) chain.setLink({ href: withScheme(url) }).run();
      else chain.unsetLink().run();
    }
    this.linkRef?.close();
  }

  /** Salva uma revisão manual. Devolve true se salvou. */
  protected async save(): Promise<boolean> {
    const editor = this.editor();
    const workspaceId = this.workspaceId();
    if (!editor || !workspaceId || this.saving() || !this.canWrite()) return false;
    if (this.live()) {
      this.snackbar.show('Na sessão ao vivo tudo é salvo sozinho. Finalize para gerar a revisão.', {
        intent: 'info',
      });
      return false;
    }
    this.saving.set(true);
    const result = await this.wiki.saveRevision(workspaceId, this.pageId(), {
      content: editor.getJSON() as DocumentJson,
      baseRevisionId: this.head()?.id ?? null,
    });
    this.saving.set(false);
    if (result.error !== undefined) {
      // 409: outra pessoa salvou antes, ou abriu uma sessão ao vivo. O texto fica no editor.
      if (result.status === 409) {
        const open = (await this.wiki.currentSession(workspaceId, this.pageId())).data?.session;
        if (open) this.sessionNotice.set(open);
        else await this.showRemote(workspaceId, true);
      } else this.snackbar.show(result.error, { intent: 'danger' });
      return false;
    }
    this.head.set(result.data);
    this.dirty.set(false);
    this.remote.set(null);
    this.snackbar.show(`Revisão #${result.data.number} salva`, { intent: 'success' });
    return true;
  }

  /**
   * "Editar ao vivo": abre (ou entra na) sessão colaborativa. Texto não salvo vira revisão antes,
   * para a sessão partir dele e nada se perder.
   */
  protected async startLive(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || this.startingLive()) return;
    this.startingLive.set(true);
    try {
      if (this.dirty() && !(await this.save())) return;
      const result = await this.wiki.startSession(workspaceId, this.pageId());
      if (result.error !== undefined) {
        this.snackbar.show(result.error, { intent: 'danger' });
        return;
      }
      await this.load(workspaceId, this.pageId());
    } finally {
      this.startingLive.set(false);
    }
  }

  /** Entra na sessão aberta por outra pessoa, descartando o texto não salvo daqui. */
  protected async joinNoticedSession(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId) return;
    const confirmed = await this.dialogs.confirm({
      title: 'Entrar na sessão ao vivo?',
      message:
        'O texto que você não salvou será descartado. Copie antes o que quiser levar para a sessão.',
      confirmLabel: 'Entrar na sessão',
      cancelLabel: 'Voltar',
      intent: 'danger',
    });
    if (confirmed) await this.load(workspaceId, this.pageId());
  }

  /** Fecha a sessão para todos e gera a revisão com o texto que está na tela. */
  protected async finalizeLive(): Promise<void> {
    const live = this.live();
    const workspaceId = this.workspaceId();
    if (!live || !workspaceId || this.finalizing()) return;
    const others = live.peers().filter((peer) => !peer.self).length;
    const confirmed = await this.dialogs.confirm({
      title: 'Finalizar a sessão ao vivo?',
      message:
        others > 0
          ? `O texto atual vira uma revisão nova e a sessão fecha para as ${others + 1} pessoas conectadas.`
          : 'O texto atual vira uma revisão nova e a sessão fecha.',
      confirmLabel: 'Finalizar e gerar revisão',
      cancelLabel: 'Continuar editando',
    });
    if (!confirmed) return;
    this.finalizing.set(true);
    try {
      if (!(await live.flush())) {
        this.snackbar.show('Sem conexão com a sessão. Tente de novo quando a conexão voltar.', {
          intent: 'danger',
        });
        return;
      }
      const result = await this.wiki.finalizeSession(workspaceId, live.session.id, live.snapshot());
      if (result.error !== undefined) {
        this.snackbar.show(result.error, { intent: 'danger' });
        return;
      }
      const revisionNumber = result.data.revision?.number ?? null;
      live.announce({ type: 'finalized', by: this.auth.user()?.name ?? '', revisionNumber });
      this.snackbar.show(
        revisionNumber
          ? `Sessão finalizada: revisão #${revisionNumber} criada`
          : 'Sessão finalizada sem mudanças: nenhuma revisão nova',
        { intent: 'success' },
      );
      await this.load(workspaceId, this.pageId());
    } finally {
      this.finalizing.set(false);
    }
  }

  /** Mostra o texto do editor comparado com a versão nova. */
  protected async compareMine(): Promise<void> {
    const remote = this.remote();
    const editor = this.editor();
    const workspaceId = this.workspaceId();
    if (!remote || !editor || !workspaceId) return;
    const latest = await this.wiki.revision(workspaceId, this.pageId(), remote.diff.to.id);
    if (latest.error !== undefined) {
      this.snackbar.show(latest.error, { intent: 'danger' });
      return;
    }
    const mine = diffMarkdown(latest.data.contentMd, toMarkdown(editor.getJSON()));
    this.remote.set({ ...remote, mine });
  }

  /** Salva o texto do editor como revisão nova, por cima da mais recente (que fica no histórico). */
  protected async keepMine(): Promise<void> {
    const remote = this.remote();
    if (!remote) return;
    this.head.set(remote.diff.to);
    await this.save();
  }

  /** Descarta o texto do editor e carrega a versão mais recente. */
  protected async takeLatest(): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: 'Usar a versão nova?',
      message: 'O que você escreveu desde a última revisão salva será descartado.',
      confirmLabel: 'Descartar o meu texto',
      cancelLabel: 'Voltar',
      intent: 'danger',
    });
    const workspaceId = this.workspaceId();
    if (confirmed && workspaceId) await this.load(workspaceId, this.pageId());
  }

  /** Usado pelo canDeactivate da rota: confirma antes de sair com alterações não salvas. */
  async confirmLeave(): Promise<boolean> {
    // Na sessão ao vivo só há risco se alguma edição ainda não chegou ao collab.
    if (this.live() && (await this.live()!.flush(2000))) return true;
    if (!this.live() && !this.dirty()) return true;
    return this.dialogs.confirm({
      title: 'Sair sem salvar?',
      message: 'As alterações desde a última revisão serão perdidas.',
      confirmLabel: 'Sair sem salvar',
      cancelLabel: 'Continuar editando',
      intent: 'danger',
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void this.save();
    }
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.dirty() || (this.live()?.pending() ?? 0) > 0) event.preventDefault();
  }

  /** `joinLive=false`: abre no modo manual mesmo com sessão aberta (o collab recusou a conexão). */
  private async load(workspaceId: string, pageId: string, joinLive = true): Promise<void> {
    const [result, pages, spaces, backlinks, session] = await Promise.all([
      this.wiki.staging(workspaceId, pageId),
      this.wiki.listAllPages(workspaceId),
      this.wiki.listSpaces(workspaceId),
      this.wiki.backlinks(workspaceId, pageId),
      this.wiki.currentSession(workspaceId, pageId),
    ]);
    if (result.error !== undefined) {
      this.loadError.set(result.error);
      return;
    }
    // Sem a lista de páginas o editor ainda funciona; os links só aparecem como quebrados.
    this.allPages.set(pages.data ?? []);
    this.spaces.set(spaces.data ?? []);
    this.backlinks.set(backlinks.data ?? []);
    const { page, revision } = result.data;
    this.loadError.set(null);
    this.remote.set(null);
    this.page.set(page);
    this.head.set(revision);
    this.dirty.set(false);
    this.sessionNotice.set(null);

    // Sessão aberta: todo mundo que abre a página entra nela e edita junto.
    this.editor()?.destroy();
    this.live()?.destroy();
    const open = joinLive ? (session.data?.session ?? null) : null;
    const me = this.auth.user();
    const live =
      open && me
        ? new LiveSession(open, me, {
            onFinalized: (message) => void this.onSessionFinalized(message),
            onRejected: () => void this.onSessionFinalized(null),
          })
        : null;
    this.live.set(live);
    const base = live ? createEditorExtensions({ undoRedo: false }) : editorExtensions;
    const editor = new Editor({
      extensions: [
        ...(live?.extensions() ?? []),
        ...base.map((extension) => (extension.name === 'pageLink' ? this.pageLinks() : extension)),
        Placeholder.configure({
          placeholder: 'Comece a escrever… (digite [[ para citar outra página)',
        }),
      ],
      // Ao vivo, o conteúdo vem do Yjs (do collab); passar `content` duplicaria o texto.
      content: live ? undefined : ((revision?.content ?? EMPTY_DOCUMENT) as JSONContent),
      editable: this.canWrite(),
      editorProps: {
        attributes: { class: 'tramaki-document', 'aria-label': `Conteúdo de ${page.title}` },
      },
    });
    editor.on('transaction', () => this.version.update((v) => v + 1));
    if (!live) editor.on('update', () => this.dirty.set(true));
    this.editor.set(editor);
  }

  /** A sessão fechou (outra pessoa finalizou, ou o collab recusou): volta ao modo normal. */
  private async onSessionFinalized(message: SessionMessage | null): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || this.finalizing() || !this.live()) return;
    this.live()?.destroy();
    this.live.set(null);
    if (!message) {
      // Recusado pelo collab: segue no modo normal; a checagem periódica tenta entrar de novo.
      this.snackbar.show('Não deu para entrar na sessão ao vivo agora.', { intent: 'danger' });
      await this.load(workspaceId, this.pageId(), false);
      return;
    }
    this.snackbar.show(
      message.revisionNumber
        ? `${message.by} finalizou a sessão: revisão #${message.revisionNumber}`
        : `${message.by} finalizou a sessão sem mudanças`,
      { intent: 'info' },
    );
    await this.load(workspaceId, this.pageId());
  }

  /** Nó `pageLink` com a view do navegador e as sugestões do `[[` (ver page-links.ts). */
  private pageLinks() {
    const byId = new Map(this.allPages().map((page) => [page.id, page]));
    const slug = () => this.current.detail()?.slug ?? '';
    const show = (props: SuggestionProps<PageNode, PageNode>) =>
      this.linkSuggestion.set({
        query: props.query,
        items: props.items,
        active: 0,
        command: (page) => props.command(page),
      });
    let unmount: (() => void) | null = null;
    return pageLinkExtension({
      page: (id) => byId.get(id),
      href: (id) => this.router.serializeUrl(this.router.createUrlTree(['/w', slug(), 'p', id])),
      open: (id) => void this.router.navigate(['/w', slug(), 'p', id]),
      suggestion: {
        // A própria página fica fora: link para si mesma não ajuda ninguém.
        items: ({ query }) =>
          matchPages(
            this.allPages().filter((page) => page.id !== this.pageId()),
            query,
          ),
        command: ({ editor, range, props: page }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: 'pageLink', attrs: { pageId: page.id, label: page.title } },
              { type: 'text', text: ' ' },
            ])
            .run();
        },
        render: () => ({
          onStart: (props) => {
            show(props);
            const menu = this.linkMenu();
            if (menu) unmount = props.mount(menu.element);
          },
          onUpdate: show,
          onExit: () => {
            unmount?.();
            unmount = null;
            this.linkSuggestion.set(null);
          },
          onKeyDown: ({ event }) => this.onSuggestionKey(event),
        }),
      },
    });
  }

  /** Setas mudam a página destacada, Enter ou Tab escolhem; Esc fica com o plugin (fecha a lista). */
  private onSuggestionKey(event: KeyboardEvent): boolean {
    const state = this.linkSuggestion();
    if (!state || !state.items.length) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      const active = (state.active + step + state.items.length) % state.items.length;
      this.linkSuggestion.set({ ...state, active });
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      state.command(state.items[state.active]!);
      return true;
    }
    return false;
  }

  /**
   * Alguém salvou outra revisão? Sem alterações locais, a página só carrega a versão nova e avisa;
   * com alterações, mostra quem salvou e o que mudou (nada é descartado sem a pessoa decidir).
   */
  private async checkRemote(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.editor() || this.saving() || this.remote()) return;
    if (this.live() || this.sessionNotice() || document.visibilityState !== 'visible') return;
    // Alguém abriu uma sessão ao vivo: sem texto não salvo, entra nela; com texto, avisa.
    const open = (await this.wiki.currentSession(workspaceId, this.pageId())).data?.session;
    if (open) {
      if (this.dirty()) this.sessionNotice.set(open);
      else {
        await this.load(workspaceId, this.pageId());
        const by = open.startedBy ? this.personName(open.startedBy) : 'Alguém';
        this.snackbar.show(`${by} abriu uma sessão ao vivo: você está editando junto`, {
          intent: 'info',
        });
      }
      return;
    }
    const result = await this.wiki.listRevisions(workspaceId, this.pageId());
    const latest = result.data?.[0];
    if (!latest || latest.id === this.head()?.id) return;
    if (this.dirty()) {
      await this.showRemote(workspaceId, false);
      return;
    }
    await this.load(workspaceId, this.pageId());
    this.snackbar.show(
      `Página atualizada: revisão #${latest.number} de ${this.authorName(latest)}`,
      {
        intent: 'info',
      },
    );
  }

  private async showRemote(workspaceId: string, onSave: boolean): Promise<void> {
    const pageId = this.pageId();
    const base = this.head();
    const [list, diff] = await Promise.all([
      this.wiki.listRevisions(workspaceId, pageId),
      this.wiki.diff(workspaceId, pageId, base?.id ?? null, null),
    ]);
    if (list.error !== undefined || diff.error !== undefined) {
      this.snackbar.show(list.error ?? diff.error ?? '', { intent: 'danger' });
      return;
    }
    const revisions = list.data.filter((revision) => revision.number > (base?.number ?? 0));
    this.remote.set({ revisions, diff: diff.data, mine: null, onSave });
  }
}

// Sem esquema, "exemplo.com" vira "https://exemplo.com" (âncoras e caminhos relativos ficam como estão).
function withScheme(url: string): string {
  return /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url) ? url : `https://${url}`;
}
