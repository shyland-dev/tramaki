import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  type TemplateRef,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  CheckboxComponent,
  DialogComponent,
  DialogService,
  EmptyStateComponent,
  IconButtonComponent,
  IconComponent,
  InputComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  SelectComponent,
  SkeletonComponent,
  SnackbarService,
  SwitchComponent,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
  type ShySelectOption,
} from '@shyland-dev/ui';
import {
  buildPageTree,
  builtinTemplates,
  MAX_IMPORT_FILES,
  MAX_NOTION_ZIP_BYTES,
  MAX_IMPORT_TOTAL_CHARS,
  type PageNode,
  type PageTemplate,
  type PageTreeNode,
  type Space,
} from '@tramaki/shared';
import { ShortcutList } from '../shortcuts/shortcut-list';
import { CurrentWorkspace } from './current-workspace';
import { WikiService } from './wiki.service';
import { I18n } from '../i18n/i18n';

/** Valor de "No topo do space" no seletor de página-mãe. */
const ROOT = 'root';
/** Valor de "Página em branco" no seletor de modelo. */
const BLANK = 'blank';

// Aba "Páginas": spaces do workspace e a árvore de páginas (Staging) do space escolhido.
/** localStorage: páginas recolhidas na árvore, por workspace. */
const COLLAPSED_KEY = 'tramaki.tree.collapsed';

function readCollapsed(workspaceId: string | null): ReadonlySet<string> {
  if (!workspaceId) return new Set();
  try {
    const ids = JSON.parse(
      localStorage.getItem(`${COLLAPSED_KEY}.${workspaceId}`) ?? '[]',
    ) as unknown;
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

@Component({
  selector: 'app-workspace-pages',
  host: {
    '(window:scroll)': 'fitSpaces()',
    '(window:resize)': 'fitSpaces()',
  },
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    CheckboxComponent,
    DialogComponent,
    EmptyStateComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    SelectComponent,
    SkeletonComponent,
    ShortcutList,
    SwitchComponent,
    TooltipDirective,
  ],
  templateUrl: './workspace-pages.html',
  styleUrl: './workspace-pages.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspacePages {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  private readonly router = inject(Router);
  protected readonly current = inject(CurrentWorkspace);

  protected readonly spaces = signal<Space[] | null>(null);
  private readonly route = inject(ActivatedRoute);
  // O space aberto fica na URL (?space=): sobrevive ao Voltar e ao recarregar. Vindo por uma aba, sem o
  // parâmetro, vale o último aberto neste workspace.
  protected readonly selectedId = signal<string | null>(
    this.route.snapshot.queryParamMap.get('space') ?? this.current.lastSpaceId(),
  );
  private readonly spacesHeading = viewChild<ElementRef<HTMLElement>>('spacesHeading');
  private readonly spacesNav = viewChild<ElementRef<HTMLElement>>('spacesNav');
  private fitFrame = 0;
  private readonly pagesHeading = viewChild<ElementRef<HTMLElement>>('pagesHeading');
  protected readonly pages = signal<PageNode[] | null>(null);
  /** Páginas publicadas na Produção (id → número da revisão), para o selo na árvore. */
  protected readonly published = signal<Map<string, number>>(new Map());
  /** Páginas com a revisão vencida (ADR 0039). */
  protected readonly overdue = signal<ReadonlySet<string>>(new Set());
  protected readonly error = signal<string | null>(null);
  protected readonly tree = computed(() => buildPageTree(this.pages() ?? []));
  protected readonly selected = computed(
    () => this.spaces()?.find((space) => space.id === this.selectedId()) ?? null,
  );
  protected readonly canWrite = computed(() => this.current.can('staging:write'));
  // Os admins podem tirar estas do papel (ADR 0031).
  protected readonly canCreateSpace = computed(() => this.current.can('space:create'));
  protected readonly canDeletePage = computed(() => this.current.can('page:delete'));

  /** Exclusão de página publicada (#157): a página e quais dela (ou das subpáginas) estão publicadas. */
  protected readonly deleting = signal<{ page: PageTreeNode; published: string[] } | null>(null);
  protected deleteConfirmation = '';
  private readonly deletePublishedDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('deletePublishedDialog');
  private deleteRef: ShyOverlayRef<unknown> | null = null;

  /** Exclusão de space com páginas (#240): o space e quantas páginas (e publicadas) saem junto. */
  protected readonly deletingSpace = signal<{
    space: Space;
    pages: number;
    published: number;
  } | null>(null);
  private readonly deleteSpaceDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('deleteSpaceDialog');

  // Criação por diálogo (#158): "Novo space" e "Nova página" (na raiz ou dentro de outra página).
  protected spaceName = '';
  protected spaceDescription = '';
  /** Space em edição (#248); null = o diálogo está criando um novo. */
  protected readonly editingSpace = signal<Space | null>(null);
  protected newPageTitle = '';
  /** Página-mãe escolhida no diálogo; ROOT = no topo do space. */
  protected newPageParent: unknown = ROOT;
  private readonly newPageDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('newPageDialog');
  private readonly newSpaceDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('newSpaceDialog');
  private newPageRef: ShyOverlayRef<unknown> | null = null;
  private newSpaceRef: ShyOverlayRef<unknown> | null = null;

  /** Opções de "Onde": o topo do space e cada página da árvore, recuada pela profundidade. */
  protected readonly parentOptions = computed<ShySelectOption[]>(() => {
    const options: ShySelectOption[] = [{ value: ROOT, label: this.i18n.t().pages.atRoot }];
    const walk = (nodes: PageTreeNode[], depth: number): void => {
      for (const node of nodes) {
        options.push({
          value: node.id,
          label: `${'— '.repeat(depth)}${this.i18n.t().pages.inside(node.title)}`,
        });
        walk(node.children, depth + 1);
      }
    };
    walk(this.tree(), 0);
    return options;
  });
  /** Modelo da página nova (ADR 0038): em branco, um do app ou um salvo no workspace. */
  protected readonly newPageTemplate = signal<unknown>(BLANK);
  private readonly templates = signal<PageTemplate[]>([]);
  protected readonly templateOptions = computed<ShySelectOption[]>(() => [
    { value: BLANK, label: this.i18n.t().pages.blankTemplate },
    ...[...this.templates(), ...builtinTemplates(this.i18n.locale())].map(({ id, name }) => ({
      value: id,
      label: name,
    })),
  ]);
  /** O modelo do workspace que está escolhido, se a pessoa puder excluir. */
  protected readonly deletableTemplate = computed(
    () =>
      this.templates().find(
        (template) => template.canDelete && template.id === this.newPageTemplate(),
      ) ?? null,
  );
  // Acesso ao space (ADR 0025): aberto a todos ou só às pessoas marcadas.
  protected readonly canManage = computed(() => this.current.can('workspace:manage'));
  /** O space do diálogo de acesso: o da linha em que o menu foi aberto, não o selecionado (#247). */
  protected readonly accessSpace = signal<Space | null>(null);
  protected readonly accessRestricted = signal(false);
  protected readonly accessPeople = signal<ReadonlySet<string>>(new Set());
  /** Convidados que ainda não responderam (ADR 0028): marcados na lista, com selo. */
  protected readonly accessPending = signal<ReadonlySet<string>>(new Set());
  /** Quem dá para marcar: admins e o dono veem tudo e ficam fora da lista. */
  protected readonly choosable = computed(() =>
    (this.current.detail()?.members ?? []).filter(
      (member) => member.role !== 'admin' && member.role !== 'owner',
    ),
  );
  private readonly accessDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('accessDialog');
  private accessRef: ShyOverlayRef<unknown> | null = null;

  protected readonly busy = signal(false);
  protected readonly importing = signal(false);

  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  /** Páginas com as subpáginas recolhidas, por workspace, guardadas neste aparelho. */
  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
  /** Páginas que têm subpáginas (as que podem recolher). */
  protected readonly parents = computed(() => {
    const ids: string[] = [];
    const walk = (nodes: PageTreeNode[]): void => {
      for (const node of nodes)
        if (node.children.length) {
          ids.push(node.id);
          walk(node.children);
        }
    };
    walk(this.tree());
    return ids;
  });
  protected readonly allCollapsed = computed(() =>
    this.parents().every((id) => this.collapsed().has(id)),
  );

  constructor() {
    afterRenderEffect(() => {
      this.spacesNav();
      this.fitSpaces();
    });
    effect(() => this.collapsed.set(readCollapsed(this.workspaceId())));
    effect(() => {
      const id = this.workspaceId();
      this.current.changes.pages(); // SSE (#162): space criado, renomeado ou excluído
      if (id) void this.loadSpaces(id);
    });
    effect(() => this.current.lastSpaceId.set(this.selectedId()));
    effect(() => {
      const id = this.workspaceId();
      const spaceId = this.selectedId();
      // SSE (#162): página nova, movida ou excluída, ou publicação aprovada (selo).
      this.current.changes.pages();
      this.current.changes.promotions();
      if (id && spaceId) void this.loadPages(id, spaceId);
    });
  }

  /**
   * A coluna de spaces vai de onde começa até o rodapé. Onde ela começa muda com a rolagem (o banner
   * sai da tela e ela gruda abaixo das abas), então o topo vai para o CSS como fração da tela.
   */
  protected fitSpaces(): void {
    cancelAnimationFrame(this.fitFrame);
    this.fitFrame = requestAnimationFrame(() => {
      const nav = this.spacesNav()?.nativeElement;
      if (!nav) return;
      const top = Math.max(nav.getBoundingClientRect().top, 0) / window.innerHeight;
      nav.style.setProperty('--_top-ratio', top.toFixed(4));
    });
  }

  protected toggle(id: string): void {
    const next = new Set(this.collapsed());
    if (!next.delete(id)) next.add(id);
    this.saveCollapsed(next);
  }

  protected expandAll(): void {
    // Só tira as deste space: as recolhidas em outro space continuam.
    const next = new Set(this.collapsed());
    for (const id of this.parents()) next.delete(id);
    this.saveCollapsed(next);
  }

  protected collapseAll(): void {
    this.saveCollapsed(new Set([...this.collapsed(), ...this.parents()]));
  }

  private saveCollapsed(next: ReadonlySet<string>): void {
    this.collapsed.set(next);
    const id = this.workspaceId();
    if (!id) return;
    try {
      localStorage.setItem(`${COLLAPSED_KEY}.${id}`, JSON.stringify([...next]));
    } catch {
      // Sem localStorage (modo privado): vale só nesta tela.
    }
  }

  protected select(space: Space): void {
    this.selectedId.set(space.id);
    // replaceUrl: trocar de space não enche o histórico do navegador.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { space: space.id },
      replaceUrl: true,
    });
  }

  /** O mesmo diálogo cria (sem space) e edita nome e descrição. */
  protected openSpaceForm(space: Space | null = null): void {
    const t = this.i18n.t().pages;
    this.editingSpace.set(space);
    this.spaceName = space?.name ?? '';
    this.spaceDescription = space?.description ?? '';
    this.newSpaceRef = this.dialogs.open(this.newSpaceDialog(), {
      ariaLabel: space ? t.editSpaceAria(space.name) : t.newSpace,
    });
  }

  protected closeNewSpace(): void {
    this.newSpaceRef?.close();
    this.newSpaceRef = null;
  }

  protected async saveSpace(): Promise<void> {
    const id = this.workspaceId();
    const name = this.spaceName.trim();
    const description = this.spaceDescription.trim();
    if (!id || !name) return;
    const editing = this.editingSpace();
    if (editing) {
      await this.run(async () => {
        const result = await this.wiki.updateSpace(id, editing.id, { name, description });
        if (result.error !== undefined) return result.error;
        this.closeNewSpace();
        this.snackbar.show(this.i18n.t().pages.spaceUpdated, { intent: 'success' });
        await this.loadSpaces(id);
        return null;
      });
      return;
    }
    await this.run(async () => {
      const result = await this.wiki.createSpace(id, {
        name,
        ...(description && { description }),
      });
      if (result.error !== undefined) return result.error;
      this.closeNewSpace();
      this.snackbar.show(this.i18n.t().pages.spaceCreated(result.data.name), { intent: 'success' });
      await this.loadSpaces(id);
      this.selectedId.set(result.data.id);
      return null;
    });
  }

  protected async openAccess(space: Space): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    const result = await this.wiki.spaceAccess(id, space.id);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.accessSpace.set(space);
    this.accessRestricted.set(result.data.restricted);
    this.accessPeople.set(new Set([...result.data.userIds, ...result.data.pendingIds]));
    this.accessPending.set(new Set(result.data.pendingIds));
    this.accessRef = this.dialogs.open(this.accessDialog(), {
      ariaLabel: this.i18n.t().pages.accessLabel,
    });
  }

  protected closeAccess(): void {
    this.accessRef?.close();
    this.accessRef = null;
  }

  protected togglePerson(userId: string, checked: boolean): void {
    const next = new Set(this.accessPeople());
    if (checked) next.add(userId);
    else next.delete(userId);
    this.accessPeople.set(next);
  }

  protected async saveAccess(space: Space): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    const members = new Set(this.choosable().map((member) => member.userId));
    await this.run(async () => {
      const result = await this.wiki.setSpaceAccess(id, space.id, {
        restricted: this.accessRestricted(),
        // Aberto: a lista não vale; restrito: só quem ainda é membro e não é admin/dono.
        userIds: this.accessRestricted()
          ? [...this.accessPeople()].filter((userId) => members.has(userId))
          : [],
      });
      if (result.error !== undefined) return result.error;
      this.closeAccess();
      this.snackbar.show(this.i18n.t().pages.accessSaved(space.name), { intent: 'success' });
      await this.loadSpaces(id);
      return null;
    });
  }

  /** "Nova página" do topo (parentId null) ou "Nova subpágina" do menu ⋯ da linha. */
  protected openNewPage(parentId: string | null): void {
    this.newPageTitle = '';
    this.newPageParent = parentId ?? ROOT;
    this.newPageTemplate.set(BLANK);
    void this.loadTemplates();
    this.newPageRef = this.dialogs.open(this.newPageDialog(), {
      ariaLabel: this.i18n.t().pages.newPage,
    });
  }

  private async loadTemplates(): Promise<void> {
    const id = this.workspaceId();
    const result = id ? await this.wiki.templates(id) : null;
    if (result && result.error === undefined) this.templates.set(result.data);
  }

  protected async removeTemplate(template: PageTemplate): Promise<void> {
    const id = this.workspaceId();
    const t = this.i18n.t();
    if (!id) return;
    const ok = await this.dialogs.confirm({
      title: t.pages.deleteTemplateTitle(template.name),
      message: t.pages.deleteTemplateMessage,
      confirmLabel: t.common.delete,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (!ok) return;
    const result = await this.wiki.deleteTemplate(id, template.id);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    else this.newPageTemplate.set(BLANK);
    await this.loadTemplates();
  }

  protected closeNewPage(): void {
    this.newPageRef?.close();
    this.newPageRef = null;
  }

  /** Cria a página e já abre o editor: quem cria uma página quer escrever nela. */
  protected async createPage(): Promise<void> {
    const id = this.workspaceId();
    const spaceId = this.selectedId();
    const slug = this.current.detail()?.slug;
    const title = this.newPageTitle.trim();
    if (!id || !spaceId || !slug || !title) return;
    const parentId =
      typeof this.newPageParent === 'string' && this.newPageParent !== ROOT
        ? this.newPageParent
        : null;
    const template = this.newPageTemplate();
    await this.run(async () => {
      const result = await this.wiki.createPage(id, spaceId, {
        title,
        parentId,
        ...(typeof template === 'string' && template !== BLANK && { templateId: template }),
      });
      if (result.error !== undefined) return result.error;
      this.closeNewPage();
      await this.router.navigate(['/w', slug, 'p', result.data.id]);
      return null;
    });
  }

  /** Importar .md (#128): lê os arquivos escolhidos e cria uma página por arquivo no space. */
  protected async importFiles(input: HTMLInputElement): Promise<void> {
    const id = this.workspaceId();
    const spaceId = this.selectedId();
    const chosen = [...(input.files ?? [])];
    input.value = '';
    if (!id || !spaceId || !chosen.length) return;
    if (chosen.some((file) => /\.zip$/i.test(file.name))) {
      await this.importNotion(id, spaceId, chosen);
      return;
    }
    if (chosen.length > MAX_IMPORT_FILES) {
      this.snackbar.show(this.i18n.t().pages.importTooMany(MAX_IMPORT_FILES), {
        intent: 'danger',
      });
      return;
    }
    this.importing.set(true);
    try {
      const files = await Promise.all(
        chosen.map(async (file) => ({ name: file.name, markdown: await file.text() })),
      );
      const total = files.reduce((sum, file) => sum + file.markdown.length, 0);
      if (total > MAX_IMPORT_TOTAL_CHARS) {
        this.snackbar.show(this.i18n.t().pages.importTooBig, {
          intent: 'danger',
        });
        return;
      }
      const result = await this.wiki.importPages(id, spaceId, { files });
      if (result.error !== undefined) {
        this.snackbar.show(result.error, { intent: 'danger' });
        return;
      }
      const count = result.data.length;
      this.snackbar.show(this.i18n.t().pages.imported(count), { intent: 'success' });
      await this.loadPages(id, spaceId);
    } finally {
      this.importing.set(false);
    }
  }

  /** Import do Notion (ADR 0022): o .zip do export vai inteiro para o server. */
  private async importNotion(id: string, spaceId: string, chosen: File[]): Promise<void> {
    const t = this.i18n.t().pages;
    const zip = chosen[0]!;
    if (chosen.length > 1) {
      this.snackbar.show(t.importZipAlone, { intent: 'danger' });
      return;
    }
    if (zip.size > MAX_NOTION_ZIP_BYTES) {
      this.snackbar.show(t.importZipTooBig(MAX_NOTION_ZIP_BYTES / 1024 / 1024), {
        intent: 'danger',
      });
      return;
    }
    this.importing.set(true);
    // Um toast só: o de progresso vira o resumo (ou o erro) no fim.
    const toast = 'notion-import';
    this.snackbar.show(t.importingNotion, { id: toast, loading: true });
    try {
      const result = await this.wiki.importNotion(id, spaceId, zip);
      if (result.error !== undefined) {
        this.snackbar.show(result.error, { id: toast, intent: 'danger' });
        return;
      }
      this.snackbar.show(t.importedNotion(result.data), {
        id: toast,
        intent: result.data.images + result.data.files + result.data.asText ? 'warning' : 'success',
      });
      await this.loadPages(id, spaceId);
    } finally {
      this.importing.set(false);
    }
  }

  /** Títulos da página e das subpáginas que estão publicadas (saem da Produção junto). */
  protected publishedIn(page: PageTreeNode): string[] {
    const own = this.published().has(page.id) ? [page.title] : [];
    return [...own, ...page.children.flatMap((child) => this.publishedIn(child))];
  }

  /** O título digitado bate com o da página? (sem diferenciar espaços nas pontas) */
  protected deleteConfirmed(): boolean {
    const target = this.deleting();
    return !!target && this.deleteConfirmation.trim() === target.page.title.trim();
  }

  /**
   * Excluir: página só em rascunho pede uma confirmação; página publicada (ela ou uma subpágina)
   * pede uma segunda, digitando o título, porque some também do que está publicado (#157).
   */
  protected async remove(page: PageTreeNode): Promise<void> {
    const published = this.publishedIn(page);
    if (published.length) {
      this.deleteConfirmation = '';
      this.deleting.set({ page, published });
      this.deleteRef = this.dialogs.open(this.deletePublishedDialog(), {
        ariaLabel: this.i18n.t().pages.deletePublishedAria(page.title),
      });
      return;
    }
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.pages.deleteConfirm(page.title),
      message: page.children.length ? t.pages.deleteWithChildren : t.pages.deleteAlone,
      confirmLabel: t.common.delete,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (confirmed) await this.deletePage(page);
  }

  /** Segunda confirmação da página publicada: só segue com o título certo. */
  protected async confirmDeletePublished(): Promise<void> {
    const target = this.deleting();
    if (!target || !this.deleteRef || !this.deleteConfirmed()) return;
    await this.closeDeletePublished();
    await this.deletePage(target.page);
  }

  /** Espera a saída do diálogo: enquanto ele está aberto, o resto da tela não recebe foco. */
  protected async closeDeletePublished(): Promise<void> {
    const ref = this.deleteRef;
    this.deleteRef = null;
    await ref?.close();
    this.deleting.set(null);
  }

  /**
   * Excluir o space: vazio pede uma confirmação; com páginas pede o nome digitado, porque todas saem
   * junto, inclusive as publicadas. A contagem vem do servidor na hora: a árvore pode estar desatualizada.
   */
  protected async removeSpace(space: Space): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    const t = this.i18n.t();
    this.busy.set(true);
    const [pages, published] = await Promise.all([
      this.wiki.listPages(id, space.id),
      this.wiki.publishedPages(id),
    ]);
    this.busy.set(false);
    if (pages.error !== undefined || published.error !== undefined) {
      this.snackbar.show((pages.error ?? published.error)!, { intent: 'danger' });
      return;
    }
    if (pages.data.length) {
      const ids = new Set(pages.data.map((page) => page.id));
      this.deleteConfirmation = '';
      this.deletingSpace.set({
        space,
        pages: ids.size,
        published: published.data.filter((item) => ids.has(item.pageId)).length,
      });
      this.deleteRef = this.dialogs.open(this.deleteSpaceDialog(), {
        ariaLabel: t.pages.deleteSpaceAria(space.name),
      });
      return;
    }
    const confirmed = await this.dialogs.confirm({
      title: t.pages.deleteConfirm(space.name),
      message: t.pages.deleteSpaceEmpty,
      confirmLabel: t.common.delete,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (confirmed) await this.deleteSpace(space);
  }

  /** O nome digitado bate com o do space? (sem diferenciar espaços nas pontas) */
  protected deleteSpaceConfirmed(): boolean {
    const target = this.deletingSpace();
    return !!target && this.deleteConfirmation.trim() === target.space.name.trim();
  }

  protected async confirmDeleteSpace(): Promise<void> {
    const target = this.deletingSpace();
    if (!target || !this.deleteRef || !this.deleteSpaceConfirmed()) return;
    await this.closeDeleteSpace();
    await this.deleteSpace(target.space);
  }

  /** Espera a saída do diálogo: enquanto ele está aberto, o resto da tela não recebe foco. */
  protected async closeDeleteSpace(): Promise<void> {
    const ref = this.deleteRef;
    this.deleteRef = null;
    await ref?.close();
    this.deletingSpace.set(null);
  }

  private async deleteSpace(space: Space): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    await this.run(async () => {
      const result = await this.wiki.deleteSpace(id, space.id);
      if (result.error !== undefined) return result.error;
      this.showDeleted(id, 'space', space.id, this.i18n.t().pages.spaceDeleted);
      await this.loadSpaces(id);
      // O botão que abriu o menu saiu da tela: sem isso o foco voltaria ao começo da página.
      this.spacesHeading()?.nativeElement.focus();
      return null;
    });
  }

  private async deletePage(page: PageTreeNode): Promise<void> {
    const id = this.workspaceId();
    const spaceId = this.selectedId();
    if (!id || !spaceId) return;
    await this.run(async () => {
      const result = await this.wiki.deletePage(id, page.id);
      if (result.error !== undefined) return result.error;
      this.showDeleted(id, 'page', page.id, this.i18n.t().pages.deleted);
      await this.loadPages(id, spaceId);
      this.pagesHeading()?.nativeElement.focus();
      return null;
    });
  }

  /** Aviso da exclusão com "Desfazer", que restaura da lixeira (ADR 0034). */
  private showDeleted(
    workspaceId: string,
    type: 'page' | 'space',
    id: string,
    message: string,
  ): void {
    const t = this.i18n.t();
    const toast = this.snackbar.show(message, {
      intent: 'success',
      action: { label: t.trash.undo },
    });
    void toast.closed.then(async (reason) => {
      if (reason !== 'action') return;
      const result = await this.wiki.restore(workspaceId, type, id);
      if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
      else await this.loadSpaces(workspaceId);
      const spaceId = this.selectedId();
      if (spaceId) await this.loadPages(workspaceId, spaceId);
    });
  }

  // Executa uma ação de escrita; a mensagem devolvida vira snackbar de erro.
  private async run(action: () => Promise<string | null>): Promise<void> {
    this.busy.set(true);
    const message = await action();
    this.busy.set(false);
    if (message) this.snackbar.show(message, { intent: 'danger' });
  }

  private async loadSpaces(workspaceId: string): Promise<void> {
    const result = await this.wiki.listSpaces(workspaceId);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.error.set(null);
    this.spaces.set(result.data);
    const stillThere = result.data.some((space) => space.id === this.selectedId());
    if (!stillThere) this.selectedId.set(result.data[0]?.id ?? null);
  }

  private async loadPages(workspaceId: string, spaceId: string): Promise<void> {
    const [result, published, overdue] = await Promise.all([
      this.wiki.listPages(workspaceId, spaceId),
      this.wiki.publishedPages(workspaceId),
      this.wiki.overdueReviews(workspaceId),
    ]);
    // A pessoa trocou de space, ou ele foi excluído, durante a busca: a resposta não vale mais.
    if (this.selectedId() !== spaceId) return;
    // Sem a lista de publicadas a árvore funciona igual, só sem o selo.
    this.published.set(
      new Map((published.data ?? []).map((item) => [item.pageId, item.revisionNumber])),
    );
    this.overdue.set(new Set(overdue.data ?? []));
    if (result.error !== undefined) this.error.set(result.error);
    else this.pages.set(result.data);
  }
}
