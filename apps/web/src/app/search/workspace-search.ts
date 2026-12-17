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
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  EmptyStateComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  TooltipDirective,
  SegmentedComponent,
  SegmentedItemComponent,
} from '@shyland-dev/ui';
import {
  foldText,
  searchTerms,
  type SearchHit,
  type SearchMode,
  type SearchStage,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { I18n } from '../i18n/i18n';

const DEBOUNCE_MS = 300;

/**
 * Busca do workspace no Staging ou na Produção: por palavras (full-text, ADR 0014) ou por
 * significado (semântica, ADR 0027, quando o server tem o modelo). O texto, a camada e o tipo ficam
 * na URL (`?q=&stage=&mode=`), para o link da busca poder ser compartilhado.
 */
@Component({
  selector: 'app-workspace-search',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    BadgeComponent,
    EmptyStateComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    TooltipDirective,
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './workspace-search.html',
  styleUrl: './workspace-search.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceSearch {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly router = inject(Router);

  /** Query params ligados pelo router. */
  readonly q = input<string>();
  readonly stage = input<string>();
  readonly mode = input<string>();

  protected readonly text = signal('');
  protected readonly layer = computed<SearchStage>(() =>
    this.stage() === 'production' || this.current.publishedOnly() ? 'production' : 'staging',
  );
  /** O server tem a busca semântica ligada (config pública). */
  protected readonly semanticAvailable = signal(false);
  protected readonly kind = computed<SearchMode>(() =>
    this.mode() === 'semantic' && this.semanticAvailable() ? 'semantic' : 'text',
  );
  protected readonly hits = signal<SearchHit[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly slug = computed(() => this.current.detail()?.slug ?? '');
  /** Palavras da busca, para destacar no trecho (na semântica o trecho não tem as mesmas palavras). */
  protected readonly terms = computed(() =>
    this.kind() === 'semantic' ? [] : searchTerms(this.q() ?? ''),
  );
  private timer?: ReturnType<typeof setTimeout>;
  private request = 0;

  constructor() {
    void inject(AuthService)
      .config()
      .then((config) => this.semanticAvailable.set(config.semanticSearch));
    // A URL manda: ao abrir um link ou voltar no histórico, o campo e o resultado acompanham.
    effect(() => {
      const q = this.q() ?? '';
      const stage = this.layer();
      const mode = this.kind();
      const workspaceId = this.current.detail()?.id;
      untracked(() => {
        if (this.text() !== q) this.text.set(q);
        if (workspaceId) void this.run(workspaceId, q, stage, mode);
      });
    });
  }

  protected type(value: string): void {
    this.text.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.navigate({ q: value.trim() || null }), DEBOUNCE_MS);
  }

  protected setStage(stage: SearchStage): void {
    this.navigate({ stage: stage === 'staging' ? null : stage });
  }

  protected setMode(mode: SearchMode): void {
    this.navigate({ mode: mode === 'text' ? null : mode });
  }

  protected link(hit: SearchHit): string[] {
    const base = ['/w', this.slug(), 'p', hit.pageId];
    return this.layer() === 'production' ? [...base, 'prod'] : base;
  }

  /** Trecho em partes, com as palavras da busca marcadas (sem HTML vindo do server). */
  protected parts(snippet: string): { text: string; match: boolean }[] {
    const terms = this.terms();
    if (!terms.length) return [{ text: snippet, match: false }];
    const words = snippet.split(/([\p{L}\p{N}]+)/u);
    return words.map((word) => ({
      text: word,
      match: terms.some((term) => foldText(word).startsWith(term)),
    }));
  }

  private navigate(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  private async run(
    workspaceId: string,
    q: string,
    stage: SearchStage,
    mode: SearchMode,
  ): Promise<void> {
    const id = ++this.request;
    if (q.trim().length < 2) {
      this.hits.set(null);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const response = await fetch(
        `/api/workspaces/${workspaceId}/search?${new URLSearchParams({ q, stage, mode })}`,
      );
      if (!response.ok) throw new Error();
      const hits = (await response.json()) as SearchHit[];
      if (id === this.request) this.hits.set(hits);
    } catch {
      if (id === this.request) this.error.set(this.i18n.t().search.failed);
    } finally {
      if (id === this.request) this.loading.set(false);
    }
  }
}
