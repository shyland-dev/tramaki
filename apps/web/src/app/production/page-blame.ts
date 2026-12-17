import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { EditorView } from '@tiptap/pm/view';
import {
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
} from '@shyland-dev/ui';
import type { BlameStamp, BlameView, PageNode } from '@tramaki/shared';
import type { BlameBlock, BlameRange } from '@tramaki/shared/editor';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import {
  authorKey,
  blameAuthors,
  blameLines,
  blameMarks,
  blameMarksKey,
  type BlameAuthor,
  type BlameLine,
} from './blame-marks';
import { DocumentView } from './document-view';

/** Com alguém editando: de quanto em quanto tempo busca a autoria (o collab grava a cada 2 a 10 s). */
const LIVE_REFRESH_MS = 4_000;
const DATE_TIME: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
};

/** Linha da margem já medida. */
interface Line extends BlameLine {
  /** Distância do topo da folha, em % da altura dela. */
  top: number;
  color: string;
  who: string;
  initials: string;
  when: string;
  excerpt: string;
}

// Autoria do texto, como um "git blame" (ADR 0029): quem editou cada trecho por último, no rascunho ou
// na versão oficial. A margem mostra a última edição de cada bloco; a cor e o clique vão até a palavra.
@Component({
  selector: 'app-page-blame',
  imports: [AlertComponent, EmptyStateComponent, IconComponent, SkeletonComponent, DocumentView],
  templateUrl: './page-blame.html',
  styleUrl: './page-blame.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageBlame {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly auth = inject(AuthService);

  readonly pageId = input.required<string>();
  readonly source = input.required<'staging' | 'production'>();
  readonly pages = input<PageNode[]>([]);
  readonly label = input('');
  /** Sessão ao vivo aberta: a autoria acompanha as edições. */
  readonly live = input(false);

  protected readonly blame = signal<BlameView | null>(null);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly authors = signal<BlameAuthor[]>([]);
  protected readonly focus = signal<string | null>(null);
  protected readonly lines = signal<Line[]>([]);
  private readonly selected = signal<{ range: BlameRange; text: string } | null>(null);
  private readonly colors = computed(
    () => new Map(this.authors().map((author) => [author.key, author.color])),
  );
  /** "Ana · 16/12/2026 14:32 · “trecho”" do trecho escolhido. */
  protected readonly detail = computed(() => {
    const picked = this.selected();
    if (!picked) return null;
    const { stamp } = picked.range;
    return {
      color: this.colorOf(stamp),
      who: this.nameOf(stamp),
      when: this.whenOf(stamp),
      text: picked.text,
    };
  });

  private view: EditorView | null = null;
  private blocks: BlameBlock[] = [];
  private readonly resize = new ResizeObserver(() => this.layout());

  protected readonly extensions = [
    blameMarks({
      blame: () => this.blame(),
      color: (stamp) => this.colorOf(stamp),
      title: (stamp) => this.titleOf(stamp),
      focus: () => this.focus(),
      selected: () => this.selected()?.range ?? null,
      pick: (range) => this.pick(range),
      rendered: (view, blocks) => {
        this.blocks = blocks;
        if (this.view !== view) {
          this.resize.disconnect();
          this.view = view;
          this.resize.observe(view.dom);
        }
        // Fora da transação do editor: medir só depois de o DOM estar pronto.
        queueMicrotask(() => this.layout());
      },
    }),
  ];

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      const source = this.source();
      // Ao vivo (#162): publicação, revisão ou sessão mudou.
      this.current.changes.promotions();
      this.current.changes.revisions();
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId, source));
    });
    effect((onCleanup) => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      const source = this.source();
      if (!workspaceId || !this.live()) return;
      const timer = setInterval(() => {
        if (document.visibilityState === 'visible') void this.load(workspaceId, pageId, source);
      }, LIVE_REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
    // Trocou o destaque, o trecho escolhido ou o idioma: repinta sem mexer no texto.
    effect(() => {
      this.focus();
      this.selected();
      this.i18n.t();
      untracked(() => this.repaint());
    });
    inject(DestroyRef).onDestroy(() => {
      this.resize.disconnect();
      this.view = null;
    });
  }

  protected toggleFocus(key: string): void {
    this.focus.update((current) => (current === key ? null : key));
  }

  /** O autor em destaque escreveu algo nesta linha? */
  protected lineHas(line: Line): boolean {
    return line.ranges.some((range) => authorKey(range.stamp) === this.focus());
  }

  protected authorName(author: BlameAuthor): string {
    return this.nameOf(author);
  }

  protected percent(share: number): string {
    const rounded = Math.round(share * 100);
    return rounded < 1 ? '<1%' : `${rounded}%`;
  }

  /** Clique na margem: mostra a edição mais recente do bloco. */
  protected pickLine(line: Line): void {
    const range = line.ranges.filter((item) => item.stamp === line.latest).at(-1);
    if (range) this.pick(range);
  }

  private pick(range: BlameRange): void {
    const text = this.view?.state.doc.textBetween(range.from, range.to, ' ', ' ').trim() ?? '';
    this.selected.set({ range, text: text.length > 60 ? `${text.slice(0, 60)}…` : text });
  }

  private async load(
    workspaceId: string,
    pageId: string,
    source: 'staging' | 'production',
  ): Promise<void> {
    const result = await this.wiki.blame(workspaceId, pageId, source);
    if (pageId !== this.pageId() || source !== this.source()) return;
    if (result.error !== undefined) {
      // Uma consulta perdida no meio da leitura não apaga o que já está na tela.
      if (!this.loaded()) this.error.set(result.error);
      return;
    }
    this.error.set(null);
    this.loaded.set(true);
    const next = result.data.blame;
    if (JSON.stringify(next) === JSON.stringify(this.blame())) return;
    this.selected.set(null);
    this.authors.set(next ? blameAuthors(next, this.authors()) : []);
    if (!this.authors().some((author) => author.key === this.focus())) this.focus.set(null);
    this.blame.set(next);
    // Mesmo texto com outra autoria: o documento não muda, então as marcas são refeitas aqui.
    this.repaint();
  }

  private repaint(): void {
    const view = this.view;
    if (view && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(blameMarksKey, true));
  }

  /** Alinha a margem com os blocos do texto. */
  private layout(): void {
    const view = this.view;
    if (!view || view.isDestroyed) return;
    const sheet = view.dom.getBoundingClientRect();
    if (!sheet.height) return;
    this.lines.set(
      blameLines(view.state.doc, this.blocks).flatMap((line) => {
        const dom = view.nodeDOM(line.pos);
        if (!(dom instanceof HTMLElement)) return [];
        const who = this.nameOf(line.latest);
        return {
          ...line,
          top: ((dom.getBoundingClientRect().top - sheet.top) / sheet.height) * 100,
          color: this.colorOf(line.latest),
          who,
          initials: initialsOf(who),
          when: this.whenOf(line.latest),
          excerpt: view.state.doc
            .textBetween(line.pos, line.pos + view.state.doc.nodeAt(line.pos)!.nodeSize, ' ', ' ')
            .trim()
            .slice(0, 40),
        };
      }),
    );
  }

  private colorOf(stamp: BlameStamp): string {
    return this.colors().get(authorKey(stamp)) ?? 'var(--shy-color-text-muted)';
  }

  private nameOf(who: Pick<BlameStamp, 'type' | 'id' | 'name'>): string {
    const t = this.i18n.t().blame;
    if (who.type === 'unknown') return t.unknown;
    if (who.type === 'agent') return who.name || t.agent;
    if (who.id && who.id === this.auth.user()?.id) return t.you;
    return who.name || t.someone;
  }

  private whenOf(stamp: BlameStamp): string {
    return stamp.at ? this.i18n.date(stamp.at, DATE_TIME) : this.i18n.t().blame.noDate;
  }

  private titleOf(stamp: BlameStamp): string {
    return `${this.nameOf(stamp)} · ${this.whenOf(stamp)}`;
  }
}

/** "Ana Souza" → "AS"; uma palavra só usa a primeira letra. */
function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined].map(
    (word) => word?.charAt(0) ?? '',
  );
  return letters.join('').toUpperCase() || '?';
}
