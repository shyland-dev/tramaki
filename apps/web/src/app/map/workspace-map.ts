import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  BadgeComponent,
  ButtonComponent,
  CheckboxComponent,
  EmptyStateComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
  SegmentedComponent,
  SegmentedItemComponent,
} from '@shyland-dev/ui';
import {
  buildPageTree,
  type IndexPage,
  type IndexSpace,
  type TreeNode,
  type WorkspaceIndex,
} from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { MapGraph } from './map-graph';
import { I18n } from '../i18n/i18n';

interface SpaceView {
  space: IndexSpace;
  tree: TreeNode<IndexPage>[];
}

// Aba "Mapa": o índice do workspace inteiro, como uma árvore genealógica. Cada página mostra o resumo,
// os assuntos e as ligações. "Copiar para IA" leva o mesmo índice em Markdown para um agente.
@Component({
  selector: 'app-workspace-map',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    BadgeComponent,
    ButtonComponent,
    CheckboxComponent,
    EmptyStateComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    TooltipDirective,
    MapGraph,
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './workspace-map.html',
  styleUrl: './workspace-map.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.graph-mode]': "mode() === 'graph'" },
})
export class WorkspaceMap {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);

  protected readonly index = signal<WorkspaceIndex | null>(null);
  protected readonly query = signal('');
  protected readonly copying = signal(false);
  /** Lista (árvore com resumos) ou grafo (#161). */
  protected readonly mode = signal<'list' | 'graph'>('list');
  protected readonly withHierarchy = signal(true);

  protected readonly spaces = computed<SpaceView[]>(() =>
    (this.index()?.spaces ?? []).map((space) => ({ space, tree: buildPageTree(space.pages) })),
  );
  private readonly titles = computed(
    () =>
      new Map(
        (this.index()?.spaces ?? []).flatMap((space) => space.pages.map((p) => [p.id, p.title])),
      ),
  );
  /** Com busca, a lista plana do que combina (título, caminho, resumo ou assuntos). */
  protected readonly matches = computed<IndexPage[] | null>(() => {
    const needle = fold(this.query().trim());
    if (!needle) return null;
    return (this.index()?.spaces ?? [])
      .flatMap((space) => space.pages)
      .filter((page) =>
        fold(
          [page.title, page.path, page.summary, ...page.headings.map((h) => h.text)].join(' '),
        ).includes(needle),
      );
  });
  protected readonly markdownUrl = computed(() => {
    const id = this.current.detail()?.id;
    return id ? this.wiki.indexMarkdownUrl(id) : null;
  });

  constructor() {
    // No celular o grafo toma a tela (sem banner e sem rolagem), como dentro de uma página.
    effect(() => this.current.fullHeight.set(this.mode() === 'graph'));
    inject(DestroyRef).onDestroy(() => this.current.fullHeight.set(false));
    effect(() => {
      const workspaceId = this.current.detail()?.id;
      // SSE (#162): páginas e spaces criados, renomeados ou excluídos, e publicações.
      this.current.changes.pages();
      this.current.changes.promotions();
      if (workspaceId) void this.load(workspaceId);
    });
  }

  protected title(pageId: string): string {
    return this.titles().get(pageId) ?? this.i18n.t().map.pageFallback;
  }

  protected link(pageId: string): string[] {
    return ['/w', this.current.detail()?.slug ?? '', 'p', pageId];
  }

  /** Copia o índice em Markdown: é só colar na conversa com o agente de IA. */
  protected async copyForAi(): Promise<void> {
    const workspaceId = this.current.detail()?.id;
    if (!workspaceId || this.copying()) return;
    this.copying.set(true);
    const result = await this.wiki.indexMarkdown(workspaceId);
    this.copying.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    try {
      await navigator.clipboard.writeText(result.data);
      this.snackbar.show(this.i18n.t().map.copied, {
        intent: 'success',
      });
    } catch {
      this.snackbar.show(this.i18n.t().map.copyFailed, { intent: 'danger' });
    }
  }

  // Sem zerar o índice antes: num aviso do SSE a tela troca os dados sem piscar o skeleton.
  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.index(workspaceId);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.index.set(result.data);
  }
}

/** Sem diferenciar maiúsculas nem acentos ("instalacao" acha "Instalação"). */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
