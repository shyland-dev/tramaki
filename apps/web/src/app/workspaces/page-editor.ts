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
  SelectComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import {
  type PageNode,
  type PromotionRequest,
  type RevisionSummary,
  type SessionMessage,
  type Space,
  type StagingDraft,
} from '@tramaki/shared';
import { EMPTY_DOCUMENT, createEditorExtensions, toMarkdown } from '@tramaki/shared/editor';
import type { SuggestionProps } from '@tiptap/suggestion';
import { TiptapEditorDirective } from 'ngx-tiptap';
import { ActivityFeed } from '../activity/activity-feed';
import { AuthService } from '../auth/auth.service';
import {
  AUTO_LANGUAGE,
  CODE_LANGUAGES,
  highlightedCodeBlock,
  PasteJsonAsCode,
} from './code-highlight';
import { CurrentWorkspace } from './current-workspace';
import { TableColumnResizing } from './table-resize';
import { TapBelowToAddLine } from './tap-below';
import { PageViews } from '../production/page-views';
import { PageExport } from './page-export';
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

/** Fora da sessão: intervalo para conferir se abriu uma sessão ou saiu revisão nova. */
const REFRESH_MS = 30_000;
/** O collab grava o documento 2 s depois da última edição (debounce); espera isso antes de publicar. */
const SAVE_SETTLE_MS = 2_500;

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

// Editor do Staging de uma página (/w/:slug/p/:pageId). Quem edita entra na sessão ao vivo (ADR 0008).
@Component({
  selector: 'app-page-editor',
  imports: [
    FormsModule,
    RouterLink,
    TiptapEditorDirective,
    ActivityFeed,
    PageBacklinks,
    PageLinkMenu,
    LiveBar,
    PageViews,
    PageExport,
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
    SelectComponent,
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
  /** Markdown do que está no editor agora (exportar .md, #128). */
  protected readonly currentMarkdown = (): string =>
    toMarkdown(this.editor()?.getJSON() ?? EMPTY_DOCUMENT);
  protected readonly head = signal<RevisionSummary | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly canWrite = computed(() => this.current.can('staging:write'));
  /** Sessão ao vivo em que o editor está conectado (null = só leitura). */
  protected readonly live = signal<LiveSession | null>(null);
  /** Rascunho do Staging (conteúdo da sessão mais recente): o que quem só lê vê fora da sessão. */
  protected readonly draft = signal<StagingDraft | null>(null);
  /** Revisão publicada na Produção (null = ainda não publicada). */
  protected readonly production = signal<RevisionSummary | null>(null);
  /** Pedido de publicação aberto da página. */
  protected readonly promotion = signal<PromotionRequest | null>(null);
  protected readonly canRequest = computed(() => this.current.can('promotion:request'));
  protected readonly requesting = signal(false);
  protected promotionMessage = '';
  protected readonly status = computed(() => {
    const draft = this.draft();
    if (draft) {
      const by = draft.editors.at(-1);
      const when = dateFormat.format(new Date(draft.updatedAt));
      return by ? `Rascunho salvo · ${this.personName(by)} · ${when}` : `Rascunho salvo · ${when}`;
    }
    const head = this.head();
    if (!head) return 'Página nova';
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
  private readonly publishDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('publishDialog');
  private publishRef: ShyOverlayRef<unknown> | null = null;
  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  constructor() {
    effect(() => {
      const workspaceId = this.workspaceId();
      const pageId = this.pageId();
      if (workspaceId) void this.load(workspaceId, pageId);
    });
    // Fora da sessão: confere de tempos em tempos e ao voltar para a aba.
    const timer = setInterval(() => void this.refresh(), REFRESH_MS);
    const onVisible = () => void this.refresh();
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

  protected readonly codeLanguages = CODE_LANGUAGES;

  /** Cursor num bloco de código? (mostra o seletor de linguagem) */
  protected inCodeBlock(): boolean {
    this.version();
    return this.editor()?.isActive('codeBlock') ?? false;
  }

  protected codeLanguage(): string {
    this.version();
    const language = this.editor()?.getAttributes('codeBlock')['language'];
    return typeof language === 'string' && language ? language : AUTO_LANGUAGE;
  }

  protected setCodeLanguage(value: unknown): void {
    const language = typeof value === 'string' && value !== AUTO_LANGUAGE ? value : null;
    this.editor()?.chain().focus().updateAttributes('codeBlock', { language }).run();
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

  /** "Enviar para produção": abre o pedido com uma mensagem opcional, como um pull request. */
  protected openPublish(): void {
    this.promotionMessage = '';
    this.publishRef = this.dialogs.open(this.publishDialog(), {
      ariaLabel: 'Enviar para produção',
    });
  }

  /**
   * Pede a publicação: espera as últimas edições chegarem ao servidor, e o server congela o rascunho
   * numa revisão imutável e abre o pedido para um revisor aprovar.
   */
  protected async requestPromotion(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || this.requesting()) return;
    this.requesting.set(true);
    await this.live()?.flush(5000);
    // O collab grava com um pequeno atraso depois de receber a edição.
    if (this.live()) await new Promise((resolve) => setTimeout(resolve, SAVE_SETTLE_MS));
    const result = await this.wiki.requestPromotion(workspaceId, this.pageId(), {
      message: this.promotionMessage.trim() || undefined,
    });
    this.requesting.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.publishRef?.close();
    this.promotion.set(result.data);
    this.head.set(result.data.revision);
    this.snackbar.show(
      `Pedido enviado: a revisão #${result.data.revision.number} aguarda um revisor.`,
      { intent: 'success' },
    );
  }

  /** Usado pelo canDeactivate da rota: só pergunta se alguma edição ainda não chegou ao servidor. */
  async confirmLeave(): Promise<boolean> {
    const live = this.live();
    if (!live || (await live.flush(2000))) return true;
    return this.dialogs.confirm({
      title: 'Sair agora?',
      message: 'Algumas edições ainda não chegaram ao servidor e podem se perder.',
      confirmLabel: 'Sair mesmo assim',
      cancelLabel: 'Esperar',
      intent: 'danger',
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      // Força de hábito: na sessão ao vivo tudo é salvo sozinho.
      if (this.live())
        this.snackbar.show('Tudo é salvo automaticamente enquanto você edita.', { intent: 'info' });
    }
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if ((this.live()?.pending() ?? 0) > 0) event.preventDefault();
  }

  /**
   * Carrega a página. Quem pode editar entra direto na sessão ao vivo (criada na hora se não houver,
   * ADR 0008); quem só lê acompanha a sessão aberta, ou vê a revisão mais recente.
   * `joinLive=false`: não conecta (o collab acabou de recusar; a checagem periódica tenta de novo).
   */
  private async load(workspaceId: string, pageId: string, joinLive = true): Promise<void> {
    const writer = this.canWrite();
    const [result, pages, spaces, backlinks, session] = await Promise.all([
      this.wiki.staging(workspaceId, pageId),
      this.wiki.listAllPages(workspaceId),
      this.wiki.listSpaces(workspaceId),
      this.wiki.backlinks(workspaceId, pageId),
      !joinLive
        ? Promise.resolve(null)
        : writer
          ? this.wiki.startSession(workspaceId, pageId).then((r) => r.data ?? null)
          : this.wiki.currentSession(workspaceId, pageId).then((r) => r.data?.session ?? null),
    ]);
    if (result.error !== undefined) {
      this.loadError.set(result.error);
      return;
    }
    // Sem a lista de páginas o editor ainda funciona; os links só aparecem como quebrados.
    this.allPages.set(pages.data ?? []);
    this.spaces.set(spaces.data ?? []);
    this.backlinks.set(backlinks.data ?? []);
    const { page, revision, draft, production, promotion } = result.data;
    this.loadError.set(null);
    this.page.set(page);
    this.head.set(revision);
    this.draft.set(draft);
    this.production.set(production);
    this.promotion.set(promotion);
    if (writer && joinLive && !session)
      this.snackbar.show('Não deu para abrir a edição ao vivo. A página fica só para leitura.', {
        intent: 'danger',
      });

    this.editor()?.destroy();
    this.live()?.destroy();
    const me = this.auth.user();
    const live =
      session && me
        ? new LiveSession(session, me, !writer, {
            onClosed: (message) => void this.onSessionClosed(message),
            onRejected: () => void this.onSessionClosed(null),
          })
        : null;
    this.live.set(live);
    const base = createEditorExtensions({
      undoRedo: live ? false : undefined,
      codeBlock: highlightedCodeBlock,
    });
    const editor = new Editor({
      extensions: [
        ...(live?.extensions() ?? []),
        ...base.map((extension) => (extension.name === 'pageLink' ? this.pageLinks() : extension)),
        PasteJsonAsCode,
        TapBelowToAddLine,
        ...(writer && live ? [TableColumnResizing] : []),
        Placeholder.configure({
          placeholder: 'Comece a escrever… (digite [[ para citar outra página)',
        }),
      ],
      // Ao vivo, o conteúdo vem do Yjs (do collab); passar `content` duplicaria o texto.
      content: live
        ? undefined
        : ((draft?.content ?? revision?.content ?? EMPTY_DOCUMENT) as JSONContent),
      editable: writer && !!live,
      editorProps: {
        attributes: { class: 'tramaki-document', 'aria-label': `Conteúdo de ${page.title}` },
      },
    });
    editor.on('transaction', () => this.version.update((v) => v + 1));
    this.editor.set(editor);
  }

  /**
   * A sessão fechou com a página aberta aqui (todos tinham saído e esta aba voltou bem na hora),
   * ou o collab recusou a conexão. Recarrega: quem edita entra numa sessão nova.
   */
  private async onSessionClosed(message: SessionMessage | null): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.live()) return;
    this.live()?.destroy();
    this.live.set(null);
    if (!message) {
      this.snackbar.show(
        'Não deu para entrar na sessão ao vivo agora. Tentando de novo em instantes.',
        {
          intent: 'danger',
        },
      );
      await this.load(workspaceId, this.pageId(), false);
      return;
    }
    this.snackbar.show(
      'A sessão anterior foi encerrada e o rascunho salvo. Abrindo uma sessão nova.',
      {
        intent: 'info',
      },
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
   * Fora da sessão (quem só lê, ou quem edita depois de uma recusa do collab): confere de tempos em
   * tempos se abriu uma sessão ou saiu revisão nova, e recarrega. Na sessão, só atualiza a publicação.
   */
  private async refresh(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.editor()) return;
    if (document.visibilityState !== 'visible') return;
    if (this.live()) {
      // Ao vivo o texto chega pelo Yjs; aqui só atualiza o que está publicado e o pedido aberto.
      const result = await this.wiki.staging(workspaceId, this.pageId());
      if (result.data) {
        this.production.set(result.data.production);
        this.promotion.set(result.data.promotion);
      }
      return;
    }
    if (this.canWrite()) {
      await this.load(workspaceId, this.pageId());
      return;
    }
    // Quem só lê: abriu uma sessão (acompanha ao vivo) ou o rascunho mudou desde que carregou.
    const result = await this.wiki.staging(workspaceId, this.pageId());
    const session = await this.wiki.currentSession(workspaceId, this.pageId());
    const changed = result.data?.draft?.updatedAt !== this.draft()?.updatedAt;
    if (session.data?.session || (result.data && changed))
      await this.load(workspaceId, this.pageId());
  }
}

// Sem esquema, "exemplo.com" vira "https://exemplo.com" (âncoras e caminhos relativos ficam como estão).
function withScheme(url: string): string {
  return /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url) ? url : `https://${url}`;
}
