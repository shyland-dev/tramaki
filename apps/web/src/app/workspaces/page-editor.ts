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
import { RouterLink } from '@angular/router';
import { Editor, type JSONContent } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
// Só tipos: traz os comandos do StarterKit (toggleBold, setLink...) para o ChainedCommands.
import type {} from '@tiptap/starter-kit';
import {
  AlertComponent,
  ButtonComponent,
  DialogComponent,
  DialogService,
  IconButtonComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import type { DocumentJson, PageNode, RevisionSummary } from '@tramaki/shared';
import { EMPTY_DOCUMENT, editorExtensions } from '@tramaki/shared/editor';
import { TiptapEditorDirective } from 'ngx-tiptap';
import { CurrentWorkspace } from './current-workspace';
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

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Editor do Staging de uma página (/w/:slug/p/:pageId). Salvar gera uma revisão imutável (origin=manual).
@Component({
  selector: 'app-page-editor',
  imports: [
    FormsModule,
    RouterLink,
    TiptapEditorDirective,
    AlertComponent,
    ButtonComponent,
    DialogComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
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
  private readonly snackbar = inject(SnackbarService);
  protected readonly current = inject(CurrentWorkspace);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();

  protected readonly marks = MARKS;
  protected readonly blocks = BLOCKS;
  protected readonly editor = signal<Editor | null>(null);
  protected readonly page = signal<PageNode | null>(null);
  protected readonly head = signal<RevisionSummary | null>(null);
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly conflict = signal<string | null>(null);
  protected readonly canWrite = computed(() => this.current.can('staging:write'));
  protected readonly status = computed(() => {
    const head = this.head();
    if (!head) return 'Nenhuma revisão salva ainda';
    const author = head.author?.name ?? 'alguém';
    return `Revisão #${head.number} · ${author} · ${dateFormat.format(new Date(head.createdAt))}`;
  });

  // Toda transação do editor incrementa a versão, para a toolbar recalcular os estados ativos.
  private readonly version = signal(0);
  private readonly linkDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('linkDialog');
  protected linkUrl = '';
  private linkRef: ShyOverlayRef<unknown> | null = null;
  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  constructor() {
    effect(() => {
      const workspaceId = this.workspaceId();
      const pageId = this.pageId();
      if (workspaceId) void this.load(workspaceId, pageId);
    });
    inject(DestroyRef).onDestroy(() => this.editor()?.destroy());
  }

  protected isActive(action: ToolbarAction): boolean {
    this.version();
    const editor = this.editor();
    return !!editor && !!action.active?.(editor);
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

  protected async save(): Promise<void> {
    const editor = this.editor();
    const workspaceId = this.workspaceId();
    if (!editor || !workspaceId || this.saving() || !this.canWrite()) return;
    this.saving.set(true);
    const result = await this.wiki.saveRevision(workspaceId, this.pageId(), {
      content: editor.getJSON() as DocumentJson,
      baseRevisionId: this.head()?.id ?? null,
    });
    this.saving.set(false);
    if (result.error !== undefined) {
      // 409: outra pessoa salvou antes. O texto fica no editor para a pessoa copiar o que quiser.
      if (result.status === 409) this.conflict.set(result.error);
      else this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.head.set(result.data);
    this.dirty.set(false);
    this.conflict.set(null);
    this.snackbar.show(`Revisão #${result.data.number} salva`, { intent: 'success' });
  }

  /** Descarta o que não foi salvo e carrega a revisão mais recente do server. */
  protected async reload(): Promise<void> {
    const workspaceId = this.workspaceId();
    if (workspaceId) await this.load(workspaceId, this.pageId());
  }

  /** Usado pelo canDeactivate da rota: confirma antes de sair com alterações não salvas. */
  async confirmLeave(): Promise<boolean> {
    if (!this.dirty()) return true;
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
    if (this.dirty()) event.preventDefault();
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    const result = await this.wiki.staging(workspaceId, pageId);
    if (result.error !== undefined) {
      this.loadError.set(result.error);
      return;
    }
    const { page, revision } = result.data;
    this.loadError.set(null);
    this.conflict.set(null);
    this.page.set(page);
    this.head.set(revision);
    this.dirty.set(false);

    this.editor()?.destroy();
    const editor = new Editor({
      extensions: [
        ...editorExtensions,
        Placeholder.configure({ placeholder: 'Comece a escrever…' }),
      ],
      content: (revision?.content ?? EMPTY_DOCUMENT) as JSONContent,
      editable: this.canWrite(),
      editorProps: { attributes: { 'aria-label': `Conteúdo de ${page.title}` } },
    });
    editor.on('transaction', () => this.version.update((v) => v + 1));
    editor.on('update', () => this.dirty.set(true));
    this.editor.set(editor);
  }
}

// Sem esquema, "exemplo.com" vira "https://exemplo.com" (âncoras e caminhos relativos ficam como estão).
function withScheme(url: string): string {
  return /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url) ? url : `https://${url}`;
}
