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
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { foldText, searchTerms, type SearchHit, type SearchStage } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { I18n } from '../i18n/i18n';

const DEBOUNCE_MS = 300;

/**
 * Busca full-text do workspace (título e conteúdo), no Staging ou na Produção. O texto e a camada
 * ficam na URL (`?q=&stage=`), para o link da busca poder ser compartilhado.
 */
@Component({
  selector: 'app-workspace-search',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './workspace-search.html',
  styleUrl: './workspace-search.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceSearch {
  protected readonly i18n = inject(I18n);
  private readonly current = inject(CurrentWorkspace);
  private readonly router = inject(Router);

  /** Query params ligados pelo router. */
  readonly q = input<string>();
  readonly stage = input<string>();

  protected readonly text = signal('');
  protected readonly layer = computed<SearchStage>(() =>
    this.stage() === 'production' ? 'production' : 'staging',
  );
  protected readonly hits = signal<SearchHit[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly slug = computed(() => this.current.detail()?.slug ?? '');
  /** Palavras da busca, para destacar no trecho. */
  protected readonly terms = computed(() => searchTerms(this.q() ?? ''));
  private timer?: ReturnType<typeof setTimeout>;
  private request = 0;

  constructor() {
    // A URL manda: ao abrir um link ou voltar no histórico, o campo e o resultado acompanham.
    effect(() => {
      const q = this.q() ?? '';
      const stage = this.layer();
      const workspaceId = this.current.detail()?.id;
      untracked(() => {
        if (this.text() !== q) this.text.set(q);
        if (workspaceId) void this.run(workspaceId, q, stage);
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

  private async run(workspaceId: string, q: string, stage: SearchStage): Promise<void> {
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
        `/api/workspaces/${workspaceId}/search?${new URLSearchParams({ q, stage })}`,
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
