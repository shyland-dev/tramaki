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
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Editor, type JSONContent } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { Placeholder } from '@tiptap/extensions';
// Só tipos: trazem os comandos (toggleBold, setLink, insertTable...) para o ChainedCommands.
import type {} from '@tiptap/starter-kit';
import type {} from '@tiptap/extension-table';
import type {} from '@tiptap/extension-list';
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
  MAX_ATTACHMENT_BYTES,
  type PageNode,
  type PromotionRequest,
  type RevisionSummary,
  type Space,
  type SpacePerson,
  type StagingDraft,
} from '@tramaki/shared';
import {
  EMPTY_DOCUMENT,
  createEditorExtensions,
  pageTitleResolver,
  toMarkdown,
  yUpdatesToDocument,
} from '@tramaki/shared/editor';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { TiptapEditorDirective } from 'ngx-tiptap';
import { ActivityFeed } from '../activity/activity-feed';
import { AuthService } from '../auth/auth.service';
import { attachmentInput, attachmentNode, imageSize, insertAttachments } from './attachments';
import type { SentFile } from './attachments';
import { highlightedCodeBlock, PasteJsonAsCode } from './code-highlight';
import { CurrentWorkspace } from './current-workspace';
import { TableColumnResizing } from './table-resize';
import { TapBelowToAddLine } from './tap-below';
import { CommentLayer } from '../comments/comment-layer';
import { PageComments } from '../comments/page-comments';
import { PageReview } from '../reviews/page-review';
import { PageMarks } from '../shortcuts/page-marks';
import { PageBlame } from '../production/page-blame';
import { PageViews } from '../production/page-views';
import { downloadPageMarkdown, printPage } from './page-export';
import { LiveBar } from './live-bar';
import { LiveSession, type DraftState } from './live-session';
import { OfflineDrafts, type SavedDraft } from '../offline/offline-drafts';
import { PageBacklinks } from './page-backlinks';
import { mentionExtension, matchPeople, mentionTargets } from './mentions';
import { MentionInput } from './mention-input';
import { SuggestionMenu, type SuggestionItem } from './suggestion-menu';
import { integrationLinkExtension, integrationPreviewHooks } from './integration-links';
import { matchPages, pageLinkExtension } from './page-links';
import { WikiService } from './wiki.service';
import { I18n } from '../i18n/i18n';
import { usePageTitle } from '../page-title';
import type { Messages } from '../i18n/pt-br';

/** Botão de formatação da toolbar. `active` diz se a marca ou o bloco está na seleção. */
type ToolbarText = Messages['editor']['toolbar'];

interface ToolbarAction {
  label: (t: ToolbarText) => string;
  icon: string;
  run: (editor: Editor) => void;
  active?: (editor: Editor) => boolean;
}

const MARKS: ToolbarAction[] = [
  {
    label: (t) => t.bold,
    icon: 'type-bold',
    run: (e) => e.chain().focus().toggleBold().run(),
    active: (e) => e.isActive('bold'),
  },
  {
    label: (t) => t.italic,
    icon: 'type-italic',
    run: (e) => e.chain().focus().toggleItalic().run(),
    active: (e) => e.isActive('italic'),
  },
  {
    label: (t) => t.strike,
    icon: 'type-strikethrough',
    run: (e) => e.chain().focus().toggleStrike().run(),
    active: (e) => e.isActive('strike'),
  },
  {
    label: (t) => t.code,
    icon: 'code',
    run: (e) => e.chain().focus().toggleCode().run(),
    active: (e) => e.isActive('code'),
  },
];

const BLOCKS: ToolbarAction[] = [
  ...([1, 2, 3] as const).map((level) => ({
    label: (t: ToolbarText) => t.heading(level),
    icon: `type-h${level}`,
    run: (e: Editor) => e.chain().focus().toggleHeading({ level }).run(),
    active: (e: Editor) => e.isActive('heading', { level }),
  })),
  {
    label: (t) => t.bulletList,
    icon: 'list-ul',
    run: (e) => e.chain().focus().toggleBulletList().run(),
    active: (e) => e.isActive('bulletList'),
  },
  {
    label: (t) => t.orderedList,
    icon: 'list-ol',
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    active: (e) => e.isActive('orderedList'),
  },
  {
    label: (t) => t.taskList,
    icon: 'list-check',
    run: (e) => e.chain().focus().toggleTaskList().run(),
    active: (e) => e.isActive('taskList'),
  },
  {
    label: (t) => t.quote,
    icon: 'quote',
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    active: (e) => e.isActive('blockquote'),
  },
  {
    label: (t) => t.codeBlock,
    icon: 'code-square',
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    active: (e) => e.isActive('codeBlock'),
  },
  {
    label: (t) => t.divider,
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
  label: (t: Messages['editor']['tableMenu']) => string;
  icon: string;
  inTable: boolean;
  run: (editor: Editor) => void;
}

const TABLE_ACTIONS: TableAction[] = [
  {
    label: (t) => t.insert,
    icon: 'table',
    inTable: false,
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    label: (t) => t.rowAbove,
    icon: 'arrow-bar-up',
    inTable: true,
    run: (e) => e.chain().focus().addRowBefore().run(),
  },
  {
    label: (t) => t.rowBelow,
    icon: 'arrow-bar-down',
    inTable: true,
    run: (e) => e.chain().focus().addRowAfter().run(),
  },
  {
    label: (t) => t.columnLeft,
    icon: 'arrow-bar-left',
    inTable: true,
    run: (e) => e.chain().focus().addColumnBefore().run(),
  },
  {
    label: (t) => t.columnRight,
    icon: 'arrow-bar-right',
    inTable: true,
    run: (e) => e.chain().focus().addColumnAfter().run(),
  },
  {
    label: (t) => t.deleteRow,
    icon: 'dash-square',
    inTable: true,
    run: (e) => e.chain().focus().deleteRow().run(),
  },
  {
    label: (t) => t.deleteColumn,
    icon: 'dash-square',
    inTable: true,
    run: (e) => e.chain().focus().deleteColumn().run(),
  },
  {
    label: (t) => t.headerRow,
    icon: 'layout-split',
    inTable: true,
    run: (e) => e.chain().focus().toggleHeaderRow().run(),
  },
  {
    label: (t) => t.deleteTable,
    icon: 'trash3',
    inTable: true,
    run: (e) => e.chain().focus().deleteTable().run(),
  },
];

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

/** Estado da lista aberta por `[[` (páginas) ou `@` (pessoas); null = fechada. */
interface OpenSuggestion {
  kind: 'page' | 'person';
  query: string;
  items: SuggestionItem[];
  active: number;
  pick: (index: number) => void;
}

// Editor do Staging de uma página (/w/:slug/p/:pageId). Quem edita entra na sessão ao vivo (ADR 0008).
@Component({
  selector: 'app-page-editor',
  imports: [
    MentionInput,
    FormsModule,
    RouterLink,
    TiptapEditorDirective,
    ActivityFeed,
    PageBacklinks,
    SuggestionMenu,
    LiveBar,
    PageBlame,
    PageComments,
    PageReview,
    PageMarks,
    PageViews,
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
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly dialogs = inject(DialogService);
  private readonly drawers = inject(DrawerService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly current = inject(CurrentWorkspace);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();
  /** Revisão a pôr no rascunho ao abrir (`?restore=`), vinda do histórico. */
  readonly restore = input<string>();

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
  /** Mostra quem editou cada trecho (ADR 0029), no lugar do editor. */
  protected readonly blaming = signal(false);
  /** Realce dos trechos comentados (ADR 0036). */
  protected readonly commentLayer = new CommentLayer();
  /** Sem rede: editando a cópia do rascunho guardada no aparelho (ADR 0024). */
  protected readonly offlineDoc = signal<Y.Doc | null>(null);
  /** Toolbar e edição: ao vivo, ou offline com a cópia do aparelho. */
  protected readonly editing = computed(
    () => this.canWrite() && (!!this.live() || !!this.offlineDoc()),
  );
  private readonly drafts = inject(OfflineDrafts);
  private stopOffline: (() => void) | null = null;
  /** Rascunho do Staging (conteúdo da sessão mais recente): o que quem só lê vê fora da sessão. */
  protected readonly draft = signal<StagingDraft | null>(null);
  /** Revisão publicada na Produção (null = ainda não publicada). */
  protected readonly production = signal<RevisionSummary | null>(null);
  /** Pedido de publicação aberto da página. */
  protected readonly promotion = signal<PromotionRequest | null>(null);
  protected readonly canRequest = computed(() => this.current.can('promotion:request'));
  protected readonly requesting = signal(false);
  protected readonly promotionMessage = signal('');
  /** Quando a cópia offline foi salva neste aparelho pela última vez. */
  private readonly offlineSavedAt = signal<number | null>(null);
  protected readonly status = computed(() => {
    const t = this.i18n.t().editor;
    const savedAt = this.offlineSavedAt();
    if (this.offlineDoc() && savedAt)
      return t.offlineSavedAt(this.i18n.date(new Date(savedAt), DATE_TIME));
    const draft = this.draft();
    if (draft) {
      const by = draft.editors.at(-1);
      const when = this.i18n.date(draft.updatedAt, DATE_TIME);
      return by ? t.draftSavedBy(this.personName(by), when) : t.draftSaved(when);
    }
    const head = this.head();
    if (!head) return t.newPage;
    return t.revisionBy(head.number, this.authorName(head), this.when(head));
  });
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Todas as páginas e spaces do workspace: títulos atuais dos links e sugestões do `[[`. */
  protected readonly allPages = signal<PageNode[]>([]);
  protected readonly spaces = signal<Space[]>([]);
  protected readonly backlinks = signal<PageNode[]>([]);
  /** Quem vê o space da página: sugestões do `@`. */
  protected readonly people = signal<SpacePerson[]>([]);
  private readonly mentionTargets = computed(() =>
    mentionTargets(this.people(), this.i18n.locale(), this.i18n.t().pageExtras.mentionGroups),
  );
  protected readonly suggestion = signal<OpenSuggestion | null>(null);
  private readonly suggestionMenu = viewChild<SuggestionMenu>('suggestionMenu');

  // Toda transação do editor incrementa a versão, para a toolbar recalcular os estados ativos.
  private readonly version = signal(0);
  private readonly linkDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('linkDialog');
  private readonly activityPanel =
    viewChild.required<TemplateRef<ShyOverlayContext>>('activityPanel');
  private readonly altDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('altDialog');
  protected altText = '';
  private uploads = 0;
  private altRef: ShyOverlayRef<unknown> | null = null;
  protected linkUrl = '';
  private linkRef: ShyOverlayRef<unknown> | null = null;
  private readonly publishDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('publishDialog');
  private publishRef: ShyOverlayRef<unknown> | null = null;
  private readonly templateDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('templateDialog');
  private templateRef: ShyOverlayRef<unknown> | null = null;
  protected templateName = '';
  protected readonly savingTemplate = signal(false);
  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  constructor() {
    usePageTitle(
      () => this.page()?.title,
      () => this.i18n.t().production.draft,
    );
    effect(() => {
      const workspaceId = this.workspaceId();
      const pageId = this.pageId();
      this.blaming.set(false);
      if (workspaceId) void this.load(workspaceId, pageId);
    });
    // Ao vivo (#162): publicação, pedido ou sessão mudou. Quem escreve só atualiza o estado publicado.
    effect(() => {
      const changed = this.current.changes.promotions() + this.current.changes.revisions();
      if (changed)
        untracked(() => void (this.canWrite() ? this.refreshPublished() : this.refresh()));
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
      this.stopOffline?.();
    });
  }

  /** "você" para a própria pessoa; o nome para os outros. */
  protected authorName(revision: RevisionSummary): string {
    return revision.author ? this.personName(revision.author) : this.i18n.t().editor.someone;
  }

  protected personName(person: { id: string; name: string }): string {
    return person.id === this.auth.user()?.id ? this.i18n.t().editor.you : person.name;
  }

  protected when(revision: RevisionSummary): string {
    return this.i18n.date(revision.createdAt, DATE_TIME);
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
  protected downloadMarkdown(title: string, fileName: string): void {
    downloadPageMarkdown(title, fileName, this.currentMarkdown());
  }

  protected printPdf(title: string): void {
    printPage(title);
  }

  protected openActivity(): void {
    this.drawers.open(this.activityPanel(), { side: 'end', dragToClose: true });
  }

  /** Botão da toolbar: escreve `[[` e a lista de páginas abre (quem não conhece o atalho também acha). */
  protected insertPageLink(): void {
    this.editor()?.chain().focus().insertContent('[[').run();
  }

  /** Botão da toolbar: escreve `@` (com espaço antes, se preciso) e a lista de pessoas abre. */
  protected insertMention(): void {
    const editor = this.editor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
    const text = before && !/\s$/.test(before) ? ' @' : '@';
    editor.chain().focus().insertContent(text).run();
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

  /** Imagem selecionada? Mostra o botão do texto alternativo. */
  protected onImage(): boolean {
    this.version();
    return this.editor()?.isActive('image') ?? false;
  }

  protected openAlt(): void {
    const editor = this.editor();
    if (!editor) return;
    this.altText = String(editor.getAttributes('image')['alt'] ?? '');
    this.altRef = this.dialogs.open(this.altDialog(), {
      ariaLabel: this.i18n.t().editor.toolbar.alt,
    });
  }

  protected applyAlt(): void {
    this.editor()?.chain().focus().updateAttributes('image', { alt: this.altText.trim() }).run();
    this.altRef?.close();
  }

  protected pickFiles(input: HTMLInputElement): void {
    const files = [...(input.files ?? [])];
    // Limpa para o mesmo arquivo poder ser escolhido de novo.
    input.value = '';
    void this.sendFiles(files);
  }

  /** Envia os arquivos (botão, colar ou arrastar) e põe no texto os que o servidor aceitou. */
  private async sendFiles(files: File[]): Promise<void> {
    const t = this.i18n.t().editor.attachments;
    const workspaceId = this.workspaceId();
    const pageId = this.pageId();
    const editor = this.editor();
    if (!workspaceId || !editor || !files.length) return;
    if (this.offlineDoc()) {
      this.snackbar.show(t.offline, { intent: 'warning' });
      return;
    }
    const toast = `attachments-${++this.uploads}`;
    this.snackbar.show(t.sending(files.length), { id: toast, loading: true });
    const sent: SentFile[] = [];
    const errors: string[] = [];
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        errors.push(t.tooBig(file.name, MAX_ATTACHMENT_BYTES / 1024 / 1024));
        continue;
      }
      const result = await this.wiki.uploadAttachment(workspaceId, pageId, file);
      if (result.error !== undefined) errors.push(`${file.name}: ${result.error}`);
      else sent.push({ info: result.data, size: result.data.image ? await imageSize(file) : null });
    }
    // A pessoa saiu da página (ou a sessão recomeçou) durante o envio: procura o editor atual.
    const target = this.editor();
    if (sent.length && (pageId !== this.pageId() || !target || !this.live())) errors.push(t.left);
    else if (target) insertAttachments(target, sent);
    this.snackbar.show(errors.length ? errors.join(' ') : t.sent(sent.length), {
      id: toast,
      intent: errors.length ? 'danger' : 'success',
    });
  }

  /** "Enviar para produção": abre o pedido com uma mensagem opcional, como um pull request. */
  private readonly review = viewChild(PageReview);

  protected openReview(): void {
    void this.review()?.open();
  }

  protected openTemplate(): void {
    this.templateName = this.page()?.title.slice(0, 80) ?? '';
    this.templateRef = this.dialogs.open(this.templateDialog(), {
      ariaLabel: this.i18n.t().editor.template.save,
    });
  }

  /** Copia o rascunho para os modelos do workspace (ADR 0038), já com as últimas edições gravadas. */
  protected async saveTemplate(): Promise<void> {
    const workspaceId = this.workspaceId();
    const name = this.templateName.trim();
    if (!workspaceId || !name || this.savingTemplate()) return;
    this.savingTemplate.set(true);
    if (this.live()) await new Promise((resolve) => setTimeout(resolve, SAVE_SETTLE_MS));
    const result = await this.wiki.createTemplate(workspaceId, { name, pageId: this.pageId() });
    this.savingTemplate.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.templateRef?.close();
    this.snackbar.show(this.i18n.t().editor.template.saved(name), { intent: 'success' });
  }

  protected openPublish(): void {
    this.promotionMessage.set('');
    this.publishRef = this.dialogs.open(this.publishDialog(), {
      ariaLabel: this.i18n.t().editor.requestApproval,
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
      message: this.promotionMessage().trim() || undefined,
    });
    this.requesting.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.publishRef?.close();
    this.promotion.set(result.data);
    this.head.set(result.data.revision);
    this.snackbar.show(this.i18n.t().editor.requestSent(result.data.revision.number), {
      intent: 'success',
    });
  }

  /** Usado pelo canDeactivate da rota: só pergunta se alguma edição ainda não chegou ao servidor. */
  async confirmLeave(): Promise<boolean> {
    const live = this.live();
    if (!live || (await live.flush(2000))) return true;
    const t = this.i18n.t().editor;
    return this.dialogs.confirm({
      title: t.leaveTitle,
      message: t.leaveMessage,
      confirmLabel: t.leaveConfirm,
      cancelLabel: t.leaveWait,
      intent: 'danger',
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      // Força de hábito: na sessão ao vivo tudo é salvo sozinho.
      if (this.live()) this.snackbar.show(this.i18n.t().editor.autosave, { intent: 'info' });
    }
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if ((this.live()?.pending() ?? 0) > 0) event.preventDefault();
  }

  /**
   * Carrega a página. Quem pode editar entra direto na sessão ao vivo (criada na hora se não houver,
   * ADR 0008); quem só lê acompanha a sessão aberta, ou vê a revisão mais recente.
   * `joinLive=false`: não conecta (o collab recusou duas vezes; a checagem periódica tenta de novo).
   * `retrying`: já é a segunda tentativa, depois de uma recusa.
   */
  private async load(
    workspaceId: string,
    pageId: string,
    joinLive = true,
    retrying = false,
  ): Promise<void> {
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
    // Sem rede: quem edita continua na cópia do rascunho guardada neste aparelho (ADR 0024).
    const saved = writer ? await this.drafts.load(workspaceId, pageId) : undefined;
    if (result.error !== undefined) {
      if (result.status === undefined && saved) {
        this.allPages.set(pages.data ?? []);
        this.openOffline(workspaceId, saved);
        return;
      }
      this.loadError.set(result.error);
      return;
    }
    this.stopOffline?.();
    // Sem a lista de páginas o editor ainda funciona; os links só aparecem como quebrados.
    this.allPages.set(pages.data ?? []);
    this.spaces.set(spaces.data ?? []);
    this.backlinks.set(backlinks.data ?? []);
    const { page, revision, draft, production, promotion } = result.data;
    this.loadError.set(null);
    this.page.set(page);
    // Sem esperar: a lista do `@` só é usada quando a pessoa digita.
    if (writer)
      void this.wiki
        .spacePeople(workspaceId, page.spaceId)
        .then((people) => this.people.set(people.data ?? []));
    this.head.set(revision);
    this.draft.set(draft);
    this.production.set(production);
    this.promotion.set(promotion);
    if (writer && joinLive && !session)
      this.snackbar.show(this.i18n.t().editor.liveFailed, {
        intent: 'danger',
      });

    this.editor()?.destroy();
    this.live()?.destroy();
    const me = this.auth.user();
    const live =
      session && me
        ? new LiveSession(
            session,
            me,
            !writer,
            {
              onClosed: () => void this.onSessionClosed(),
              onRejected: () => void this.onSessionRejected(retrying),
              persist: (state) =>
                void this.drafts.save(workspaceId, { page, ...state, editedAt: Date.now() }),
              onConflict: (state) => this.saveOfflineCopy(workspaceId, page, state),
            },
            saved?.dirty ? saved : undefined,
          )
        : null;
    this.live.set(live);
    const base = createEditorExtensions({
      undoRedo: live ? false : undefined,
      codeBlock: highlightedCodeBlock,
    });
    const editor = new Editor({
      extensions: [
        ...(live?.extensions() ?? []),
        ...base.map((extension) =>
          extension.name === 'pageLink'
            ? this.pageLinks()
            : extension.name === 'integrationLink'
              ? integrationLinkExtension(integrationPreviewHooks(this.wiki, this.workspaceId))
              : extension.name === 'mention'
                ? this.mentions()
                : attachmentNode(extension),
        ),
        attachmentInput((files) => void this.sendFiles(files)),
        PasteJsonAsCode,
        TapBelowToAddLine,
        this.commentLayer.extension,
        ...(writer && live ? [TableColumnResizing] : []),
        Placeholder.configure({
          placeholder: this.i18n.t().editor.placeholder,
        }),
      ],
      // Ao vivo, o conteúdo vem do Yjs (do collab); passar `content` duplicaria o texto.
      content: live
        ? undefined
        : ((draft?.content ?? revision?.content ?? EMPTY_DOCUMENT) as JSONContent),
      editable: writer && !!live,
      editorProps: {
        attributes: {
          class: 'tramaki-document',
          'aria-label': this.i18n.t().editor.contentOf(page.title),
        },
      },
    });
    editor.on('transaction', () => this.version.update((v) => v + 1));
    this.editor.set(editor);
    const restore = this.restore();
    if (restore && writer) await this.restoreRevision(workspaceId, pageId, restore, editor);
  }

  /** Troca o texto do rascunho pelo de uma revisão antiga, como uma edição da sessão (ADR 0034). */
  private async restoreRevision(
    workspaceId: string,
    pageId: string,
    revisionId: string,
    editor: Editor,
  ): Promise<void> {
    // Sai da URL antes: recarregar a página não pode restaurar de novo.
    void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    const t = this.i18n.t().production;
    const [result, ready] = await Promise.all([
      this.wiki.revision(workspaceId, pageId, revisionId),
      this.live()?.flush(10_000) ?? false,
    ]);
    if (result.error !== undefined || !ready || editor.isDestroyed) {
      this.snackbar.show(result.error ?? t.restoreFailed, { intent: 'danger' });
      return;
    }
    editor.commands.setContent(result.data.content as JSONContent);
    this.snackbar.show(t.restoreDone(result.data.number), { intent: 'success' });
  }

  /**
   * Edição sem rede: o editor trabalha no documento Yjs guardado no aparelho, e cada edição volta
   * para lá. Quando a rede volta, a página recarrega e a sessão ao vivo junta as edições.
   */
  private openOffline(workspaceId: string, saved: SavedDraft): void {
    this.editor()?.destroy();
    this.live()?.destroy();
    this.live.set(null);
    this.stopOffline?.();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, saved.update);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const persist = () => {
      timer = null;
      const editedAt = Date.now();
      this.offlineSavedAt.set(editedAt);
      void this.drafts.save(workspaceId, {
        ...saved,
        update: Y.encodeStateAsUpdate(doc),
        dirty: true,
        editedAt,
      });
    };
    doc.on('update', () => (timer ??= setTimeout(persist, 500)));
    const online = () => void this.load(workspaceId, this.pageId());
    window.addEventListener('online', online, { once: true });
    this.stopOffline = () => {
      window.removeEventListener('online', online);
      if (timer) {
        clearTimeout(timer);
        persist();
      }
      doc.destroy();
      this.offlineDoc.set(null);
      this.stopOffline = null;
    };
    this.offlineDoc.set(doc);
    this.offlineSavedAt.set(saved.editedAt);
    this.loadError.set(null);
    this.page.set(saved.page);
    this.head.set(null);
    this.draft.set(null);
    this.production.set(null);
    this.promotion.set(null);
    const editor = new Editor({
      extensions: [
        Collaboration.configure({ document: doc }),
        ...createEditorExtensions({ undoRedo: false, codeBlock: highlightedCodeBlock }).map(
          (extension) =>
            extension.name === 'pageLink' ? this.pageLinks() : attachmentNode(extension),
        ),
        attachmentInput((files) => void this.sendFiles(files)),
        PasteJsonAsCode,
        TapBelowToAddLine,
        TableColumnResizing,
        Placeholder.configure({ placeholder: this.i18n.t().editor.placeholder }),
      ],
      editable: true,
      editorProps: {
        attributes: {
          class: 'tramaki-document',
          'aria-label': this.i18n.t().editor.contentOf(saved.page.title),
        },
      },
    });
    editor.on('transaction', () => this.version.update((v) => v + 1));
    this.editor.set(editor);
  }

  /**
   * As edições offline não dão para juntar (a página ganhou uma revisão nova e a sessão recomeçou):
   * a versão offline vira uma página irmã no Staging, para a pessoa juntar à mão (ADR 0024).
   */
  private async saveOfflineCopy(
    workspaceId: string,
    page: PageNode,
    state: DraftState,
  ): Promise<boolean> {
    const t = this.i18n.t().editor;
    const created = await this.wiki.createPage(workspaceId, page.spaceId, {
      title: t.offlineCopyTitle(page.title).slice(0, 160),
      parentId: page.parentId,
    });
    const saved =
      created.error === undefined &&
      (
        await this.wiki.saveRevision(workspaceId, created.data.id, {
          content: yUpdatesToDocument([state.update]) as { type: 'doc' },
          baseRevisionId: null,
        })
      ).error === undefined;
    if (!saved || created.error !== undefined) {
      this.snackbar.show(t.offlineCopyFailed, { intent: 'danger' });
      return false;
    }
    const copy = created.data;
    const toast = this.snackbar.show(t.offlineCopySaved(copy.title), {
      intent: 'warning',
      duration: 0,
      action: { label: t.offlineCopyOpen },
    });
    void toast.closed.then((reason) => {
      if (reason === 'action')
        void this.router.navigate(['/w', this.current.detail()?.slug ?? '', 'p', copy.id]);
    });
    return true;
  }

  /**
   * O collab recusou a conexão. Na primeira vez, entra logo numa sessão nova, sem avisar: a que o server
   * devolveu pode ter fechado antes de esta aba conectar (#378). Na segunda, avisa e fica só na leitura.
   */
  private async onSessionRejected(retrying: boolean): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.live()) return;
    this.live()?.destroy();
    this.live.set(null);
    if (retrying)
      this.snackbar.show(this.i18n.t().editor.joinFailed, {
        intent: 'danger',
      });
    await this.load(workspaceId, this.pageId(), !retrying, true);
  }

  /**
   * A sessão fechou com a página aberta aqui (todos tinham saído e esta aba voltou bem na hora).
   * Recarrega: quem edita entra numa sessão nova.
   */
  private async onSessionClosed(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.live()) return;
    this.live()?.destroy();
    this.live.set(null);
    this.snackbar.show(this.i18n.t().editor.sessionReplaced, { intent: 'info' });
    await this.load(workspaceId, this.pageId());
  }

  /** Nó `pageLink` com a view do navegador e as sugestões do `[[` (ver page-links.ts). */
  private pageLinks() {
    const byId = new Map(this.allPages().map((page) => [page.id, page]));
    const byTitle = pageTitleResolver(this.allPages());
    const slug = () => this.current.detail()?.slug ?? '';
    return pageLinkExtension({
      page: (id) => byId.get(id),
      byTitle: (title) => byTitle(title, this.page()?.spaceId),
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
        render: this.suggestionList('page', (page) => ({
          id: page.id,
          title: page.title,
          note: this.spaces().find((space) => space.id === page.spaceId)?.name,
        })),
      },
    });
  }

  /** Nó `mention` com as sugestões do `@`: quem vê o space desta página (ADR 0028). */
  private mentions() {
    return mentionExtension({
      items: ({ query }) => matchPeople(this.mentionTargets(), query),
      command: ({ editor, range, props: person }) => {
        editor
          .chain()
          .focus()
          .insertContentAt(range, [
            { type: 'mention', attrs: { userId: person.id, label: person.name } },
            { type: 'text', text: ' ' },
          ])
          .run();
      },
      render: this.suggestionList('person', ({ id, name, note }) => ({ id, title: name, note })),
    });
  }

  /** Liga um plugin de sugestão à lista única da tela. */
  private suggestionList<T>(
    kind: OpenSuggestion['kind'],
    toItem: (value: T) => SuggestionItem,
  ): NonNullable<SuggestionOptions<T, T>['render']> {
    return () => {
      let unmount: (() => void) | null = null;
      const show = (props: SuggestionProps<T, T>) =>
        this.suggestion.set({
          kind,
          query: props.query,
          items: props.items.map(toItem),
          active: 0,
          pick: (index) => props.command(props.items[index]!),
        });
      return {
        onStart: (props) => {
          show(props);
          const menu = this.suggestionMenu();
          if (menu) unmount = props.mount(menu.element);
        },
        onUpdate: show,
        onExit: () => {
          unmount?.();
          unmount = null;
          this.suggestion.set(null);
        },
        onKeyDown: ({ event }) => this.onSuggestionKey(event),
      };
    };
  }

  /** Setas mudam o item destacado, Enter ou Tab escolhem; Esc fica com o plugin (fecha a lista). */
  private onSuggestionKey(event: KeyboardEvent): boolean {
    const state = this.suggestion();
    if (!state || !state.items.length) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      const active = (state.active + step + state.items.length) % state.items.length;
      this.suggestion.set({ ...state, active });
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      state.pick(state.active);
      return true;
    }
    return false;
  }

  /** Atualiza só o que está publicado e o pedido aberto, sem mexer no texto. */
  private async refreshPublished(): Promise<void> {
    const workspaceId = this.workspaceId();
    const pageId = this.pageId();
    if (!workspaceId || !this.editor() || this.offlineDoc()) return;
    const result = await this.wiki.staging(workspaceId, pageId);
    if (!result.data || pageId !== this.pageId()) return;
    this.production.set(result.data.production);
    this.promotion.set(result.data.promotion);
  }

  /**
   * Fora da sessão (quem só lê, ou quem edita depois de uma recusa do collab): confere de tempos em
   * tempos se abriu uma sessão ou saiu revisão nova, e recarrega. Na sessão, só atualiza a publicação.
   */
  private async refresh(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (!workspaceId || !this.editor() || this.offlineDoc()) return;
    if (document.visibilityState !== 'visible') return;
    if (this.live()) {
      // Ao vivo o texto chega pelo Yjs; aqui só atualiza o que está publicado e o pedido aberto.
      await this.refreshPublished();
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
