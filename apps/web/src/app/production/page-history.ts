import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  REVISION_ORIGIN_LABELS_BY_LOCALE,
  type DiffLine,
  type PageNode,
  type Revision,
  type RevisionSummary,
} from '@tramaki/shared';
import { formatDate } from '../promotions/promotion-format';
import { RevisionDiffView } from '../revisions/revision-diff';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { DocumentView } from './document-view';
import { PageViews } from './page-views';
import { I18n } from '../i18n/i18n';
import { usePageTitle } from '../page-title';

type Opened =
  | { id: string; mode: 'diff'; lines: DiffLine[] | null }
  | { id: string; mode: 'content'; revision: Revision | null };

// /w/:slug/p/:pageId/history: todas as revisões da página (imutáveis), de onde vieram, quem fez, qual
// está na Produção, o que cada uma mudou e o texto completo de qualquer versão.
@Component({
  selector: 'app-page-history',
  imports: [
    DocumentView,
    PageViews,
    RevisionDiffView,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    RouterLink,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './page-history.html',
  styleUrl: './page-history.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageHistory {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly router = inject(Router);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly pageId = input.required<string>();

  protected readonly page = signal<PageNode | null>(null);
  protected readonly revisions = signal<RevisionSummary[] | null>(null);
  protected readonly productionId = signal<string | null>(null);
  protected readonly pages = signal<PageNode[]>([]);
  protected readonly opened = signal<Opened | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly origins = computed(() => REVISION_ORIGIN_LABELS_BY_LOCALE[this.i18n.locale()]);

  constructor() {
    usePageTitle(
      () => this.page()?.title,
      () => this.i18n.t().production.history,
    );
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      this.current.changes.revisions(); // ao vivo (#162)
      this.current.changes.promotions();
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId));
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  /** Abre (ou fecha) o diff com a revisão anterior. */
  protected async showDiff(index: number): Promise<void> {
    const list = this.revisions() ?? [];
    const revision = list[index]!;
    if (this.isOpen(revision.id, 'diff')) return this.opened.set(null);
    this.opened.set({ id: revision.id, mode: 'diff', lines: null });
    const previous = list[index + 1] ?? null;
    const result = await this.wiki.diff(
      this.current.detail()!.id,
      this.pageId(),
      previous?.id ?? null,
      revision.id,
    );
    if (result.error !== undefined) {
      this.opened.set(null);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    if (this.isOpen(revision.id, 'diff'))
      this.opened.set({ id: revision.id, mode: 'diff', lines: result.data.lines });
  }

  /** Abre (ou fecha) o texto completo desta versão. */
  protected async showContent(revisionId: string): Promise<void> {
    if (this.isOpen(revisionId, 'content')) return this.opened.set(null);
    this.opened.set({ id: revisionId, mode: 'content', revision: null });
    const result = await this.wiki.revision(this.current.detail()!.id, this.pageId(), revisionId);
    if (result.error !== undefined) {
      this.opened.set(null);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    if (this.isOpen(revisionId, 'content'))
      this.opened.set({ id: revisionId, mode: 'content', revision: result.data });
  }

  /**
   * O editor troca o texto dentro da sessão ao vivo (`?restore=`): vale com mais gente editando, e dá para
   * desfazer. Nada é reescrito no histórico.
   */
  protected async restore(revision: RevisionSummary): Promise<void> {
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.production.restoreTitle(revision.number),
      message: t.production.restoreMessage,
      confirmLabel: t.trash.restore,
      cancelLabel: t.common.cancel,
    });
    if (confirmed)
      await this.router.navigate(['/w', this.current.detail()!.slug, 'p', this.pageId()], {
        queryParams: { restore: revision.id },
      });
  }

  protected isOpen(revisionId: string, mode: Opened['mode']): boolean {
    const opened = this.opened();
    return opened?.id === revisionId && opened.mode === mode;
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    // Mesma página (aviso ao vivo): atualiza a lista sem fechar o que está aberto.
    if (this.page()?.id !== pageId) {
      this.revisions.set(null);
      this.opened.set(null);
    }
    const [staging, revisions, pages] = await Promise.all([
      this.wiki.staging(workspaceId, pageId),
      this.wiki.listRevisions(workspaceId, pageId),
      this.wiki.listAllPages(workspaceId),
    ]);
    const failed = staging.error ?? revisions.error;
    if (failed !== undefined) {
      this.error.set(failed);
      return;
    }
    this.error.set(null);
    this.page.set(staging.data!.page);
    this.productionId.set(staging.data!.production?.id ?? null);
    this.pages.set(pages.data ?? []);
    this.revisions.set(revisions.data!);
  }
}
