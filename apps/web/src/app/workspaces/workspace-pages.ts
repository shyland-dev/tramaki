import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  DialogComponent,
  DialogService,
  EmptyStateComponent,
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
  buildPageTree,
  MAX_IMPORT_FILES,
  MAX_IMPORT_TOTAL_CHARS,
  type PageNode,
  type PageTreeNode,
  type Space,
} from '@tramaki/shared';
import { CurrentWorkspace } from './current-workspace';
import { WikiService } from './wiki.service';

// Aba "Páginas": spaces do workspace e a árvore de páginas (Staging) do space escolhido.
@Component({
  selector: 'app-workspace-pages',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    AlertComponent,
    ButtonComponent,
    DialogComponent,
    EmptyStateComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './workspace-pages.html',
  styleUrl: './workspace-pages.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspacePages {
  private readonly wiki = inject(WikiService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly current = inject(CurrentWorkspace);

  protected readonly spaces = signal<Space[] | null>(null);
  // Volta do editor com ?space= mantém o space que estava aberto.
  protected readonly selectedId = signal<string | null>(
    inject(ActivatedRoute).snapshot.queryParamMap.get('space'),
  );
  protected readonly pages = signal<PageNode[] | null>(null);
  /** Páginas publicadas na Produção (id → número da revisão), para o selo na árvore. */
  protected readonly published = signal<Map<string, number>>(new Map());
  protected readonly error = signal<string | null>(null);
  protected readonly tree = computed(() => buildPageTree(this.pages() ?? []));
  protected readonly selected = computed(
    () => this.spaces()?.find((space) => space.id === this.selectedId()) ?? null,
  );
  protected readonly canWrite = computed(() => this.current.can('staging:write'));

  /** Exclusão de página publicada (#157): a página e quais dela (ou das subpáginas) estão publicadas. */
  protected readonly deleting = signal<{ page: PageTreeNode; published: string[] } | null>(null);
  protected deleteConfirmation = '';
  private readonly deletePublishedDialog =
    viewChild.required<TemplateRef<ShyOverlayContext>>('deletePublishedDialog');
  private deleteRef: ShyOverlayRef<unknown> | null = null;

  // Formulários inline: novo space, página na raiz e subpágina (id do pai em `addingUnder`).
  protected readonly creatingSpace = signal(false);
  protected spaceName = '';
  protected rootTitle = '';
  protected readonly addingUnder = signal<string | null>(null);
  protected childTitle = '';
  protected readonly busy = signal(false);
  protected readonly importing = signal(false);

  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);

  constructor() {
    effect(() => {
      const id = this.workspaceId();
      if (id) void this.loadSpaces(id);
    });
    effect(() => {
      const id = this.workspaceId();
      const spaceId = this.selectedId();
      if (id && spaceId) void this.loadPages(id, spaceId);
    });
  }

  protected select(space: Space): void {
    this.addingUnder.set(null);
    this.selectedId.set(space.id);
  }

  protected async createSpace(): Promise<void> {
    const id = this.workspaceId();
    const name = this.spaceName.trim();
    if (!id || !name) return;
    await this.run(async () => {
      const result = await this.wiki.createSpace(id, { name });
      if (result.error !== undefined) return result.error;
      this.spaceName = '';
      this.creatingSpace.set(false);
      await this.loadSpaces(id);
      this.selectedId.set(result.data.id);
      return null;
    });
  }

  protected async createPage(parentId: string | null): Promise<void> {
    const id = this.workspaceId();
    const spaceId = this.selectedId();
    const title = (parentId ? this.childTitle : this.rootTitle).trim();
    if (!id || !spaceId || !title) return;
    await this.run(async () => {
      const result = await this.wiki.createPage(id, spaceId, { title, parentId });
      if (result.error !== undefined) return result.error;
      if (parentId) {
        this.childTitle = '';
        this.addingUnder.set(null);
      } else {
        this.rootTitle = '';
      }
      await this.loadPages(id, spaceId);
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
    if (chosen.length > MAX_IMPORT_FILES) {
      this.snackbar.show(`Importe no máximo ${MAX_IMPORT_FILES} arquivos por vez.`, {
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
        this.snackbar.show('Os arquivos passam de 4 MB juntos. Importe em lotes menores.', {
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
      this.snackbar.show(
        count === 1
          ? 'Página importada como rascunho'
          : `${count} páginas importadas como rascunho`,
        { intent: 'success' },
      );
      await this.loadPages(id, spaceId);
    } finally {
      this.importing.set(false);
    }
  }

  protected startChild(page: PageTreeNode): void {
    this.childTitle = '';
    this.addingUnder.set(this.addingUnder() === page.id ? null : page.id);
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
        ariaLabel: `Excluir página publicada: ${page.title}`,
      });
      return;
    }
    const confirmed = await this.dialogs.confirm({
      title: `Excluir "${page.title}"?`,
      message: page.children.length
        ? 'A página e todas as subpáginas saem da árvore.'
        : 'A página sai da árvore.',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      intent: 'danger',
    });
    if (confirmed) await this.deletePage(page);
  }

  /** Segunda confirmação da página publicada: só segue com o título certo. */
  protected async confirmDeletePublished(): Promise<void> {
    const target = this.deleting();
    if (!target || !this.deleteConfirmed()) return;
    this.closeDeletePublished();
    await this.deletePage(target.page);
  }

  protected closeDeletePublished(): void {
    this.deleteRef?.close();
    this.deleteRef = null;
    this.deleting.set(null);
  }

  private async deletePage(page: PageTreeNode): Promise<void> {
    const id = this.workspaceId();
    const spaceId = this.selectedId();
    if (!id || !spaceId) return;
    await this.run(async () => {
      const result = await this.wiki.deletePage(id, page.id);
      if (result.error !== undefined) return result.error;
      this.snackbar.show('Página excluída', { intent: 'success' });
      await this.loadPages(id, spaceId);
      return null;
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
    const [result, published] = await Promise.all([
      this.wiki.listPages(workspaceId, spaceId),
      this.wiki.publishedPages(workspaceId),
    ]);
    // Sem a lista de publicadas a árvore funciona igual, só sem o selo.
    this.published.set(
      new Map((published.data ?? []).map((item) => [item.pageId, item.revisionNumber])),
    );
    if (result.error !== undefined) this.error.set(result.error);
    else this.pages.set(result.data);
  }
}
