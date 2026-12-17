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
import { RouterLink } from '@angular/router';
import {
  AvatarComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
  SegmentedComponent,
  SegmentedItemComponent,
} from '@shyland-dev/ui';
import {
  describeAudit,
  describeSystemAudit,
  type AuditCategory,
  type AuditEvent,
  type DiffLine,
} from '@tramaki/shared';
import { RevisionDiffView } from '../revisions/revision-diff';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { I18n } from '../i18n/i18n';

const PAGE_SIZE = 30;
/** Filtros da atividade; o nome de cada um vem do dicionário (`activity.filters`). */
const FILTERS: { value: AuditCategory; icon: string; members?: boolean }[] = [
  { value: 'all', icon: 'list-ul' },
  { value: 'pages', icon: 'journal-text' },
  { value: 'revisions', icon: 'clock-history' },
  { value: 'promotions', icon: 'send-check' },
  { value: 'members', icon: 'people', members: true },
];

const ICONS: Record<string, string> = {
  workspace: 'house-door',
  invitation: 'send',
  member: 'people',
  space: 'folder-plus',
  page: 'journal-text',
  revision: 'floppy',
  session: 'broadcast',
  promotion: 'send-check',
  comment: 'chat-left-text',
  template: 'journal-plus',
  webhook: 'bell',
};

/** Eventos com "Ver o que mudou": revisões, sessões e publicações (contra a Produção anterior). */
const DIFF_ACTIONS = new Set<AuditEvent['action']>([
  'revision.created',
  'session.finalized',
  'promotion.requested',
  'promotion.approved',
]);

interface DayGroup {
  label: string;
  events: AuditEvent[];
}

// Atividade do workspace (ou de uma página): quem fez o quê e quando, com o diff de cada revisão e de cada sessão ao vivo.
@Component({
  selector: 'app-activity-feed',
  imports: [
    RouterLink,
    RevisionDiffView,
    AvatarComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './activity-feed.html',
  styleUrl: './activity-feed.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivityFeed {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly current = inject(CurrentWorkspace, { optional: true });

  readonly workspaceId = input.required<string>();
  readonly workspaceSlug = input.required<string>();
  /** Só a atividade desta página (sem filtros). */
  readonly pageId = input<string | null>(null);
  /** Mostra o filtro "Membros" (quem gerencia membros). */
  readonly canSeeMembers = input(false);

  protected readonly category = signal<AuditCategory>('all');
  protected readonly events = signal<AuditEvent[] | null>(null);
  protected readonly hasMore = signal(false);
  protected readonly loadingMore = signal(false);
  /** Diff aberto por evento de revisão (id do evento → linhas). */
  protected readonly diffs = signal<Record<string, DiffLine[] | 'loading'>>({});

  protected readonly filters = computed(() => {
    const names = this.i18n.t().activity.filters;
    return FILTERS.filter((filter) => !filter.members || this.canSeeMembers()).map((filter) => ({
      ...filter,
      label: names[filter.value],
    }));
  });
  protected readonly groups = computed<DayGroup[]>(() => {
    const groups: DayGroup[] = [];
    for (const event of this.events() ?? []) {
      const label = this.dayLabel(new Date(event.createdAt));
      const last = groups.at(-1);
      if (last?.label === label) last.events.push(event);
      else groups.push({ label, events: [event] });
    }
    return groups;
  });

  constructor() {
    // Recarrega ao trocar o filtro, o workspace ou a página.
    effect(() => {
      this.category();
      this.pageId();
      void this.load(this.workspaceId());
    });
    effect(() => {
      if (this.current?.anyChange()) untracked(() => void this.loadNew());
    });
  }

  protected describe(event: AuditEvent): string {
    return describeAudit(event, this.i18n.locale());
  }

  protected describeSystem(event: AuditEvent): string {
    return describeSystemAudit(event, this.i18n.locale());
  }

  /** Ícone no lugar do avatar quando ninguém fez a ação: sessão ao vivo ou o próprio sistema. */
  protected systemIcon(event: AuditEvent): string {
    return event.action.startsWith('session.') ? 'broadcast' : 'shield-check';
  }

  protected time(event: AuditEvent): string {
    return this.i18n.date(event.createdAt, { timeStyle: 'short' });
  }

  /** "Hoje", "Ontem" ou a data por extenso, no idioma atual. */
  private dayLabel(date: Date): string {
    const t = this.i18n.t().activity;
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return t.today;
    if (date.toDateString() === yesterday.toDateString()) return t.yesterday;
    return this.i18n.date(date, { dateStyle: 'long' });
  }

  protected icon(event: AuditEvent): string {
    return ICONS[event.action.split('.')[0]!] ?? 'clock-history';
  }

  protected lines(event: AuditEvent): { added: number; removed: number } | null {
    if (!DIFF_ACTIONS.has(event.action)) return null;
    if (event.action === 'session.finalized' && !event.data['changed']) return null;
    return { added: Number(event.data['added'] ?? 0), removed: Number(event.data['removed'] ?? 0) };
  }

  /** Link para a página do evento, se ela ainda existe na árvore. */
  protected pageLink(event: AuditEvent): string[] | null {
    // No painel da própria página o link seria redundante.
    if (!event.pageId || event.action === 'page.deleted' || this.pageId()) return null;
    return ['/w', this.workspaceSlug(), 'p', event.pageId];
  }

  protected setCategory(category: AuditCategory): void {
    this.category.set(category);
  }

  protected async toggleDiff(event: AuditEvent): Promise<void> {
    const open = this.diffs();
    if (open[event.id]) {
      this.diffs.set(without(open, event.id));
      return;
    }
    this.diffs.set({ ...open, [event.id]: 'loading' });
    const result =
      event.action === 'session.finalized'
        ? await this.wiki.sessionDiff(this.workspaceId(), String(event.data['sessionId']))
        : await this.wiki.diff(
            this.workspaceId(),
            event.pageId ?? '',
            (event.data['previousRevisionId'] as string | null) ?? null,
            (event.data['revisionId'] as string | undefined) ?? null,
          );
    if (result.error !== undefined) {
      this.diffs.set(without(this.diffs(), event.id));
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.diffs.set({ ...this.diffs(), [event.id]: result.data.lines });
  }

  protected async loadMore(): Promise<void> {
    const last = this.events()?.at(-1);
    if (!last) return;
    this.loadingMore.set(true);
    const result = await this.wiki.activity(this.workspaceId(), {
      ...this.query(),
      before: last.createdAt,
    });
    this.loadingMore.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.events.set([...(this.events() ?? []), ...result.data]);
    this.hasMore.set(result.data.length === PAGE_SIZE);
  }

  /** Recarrega do zero (ex.: depois de salvar uma revisão). */
  async refresh(): Promise<void> {
    await this.load(this.workspaceId());
  }

  /** Ao vivo (#162): põe os eventos novos no topo, sem perder a rolagem nem os diffs abertos. */
  private async loadNew(): Promise<void> {
    if (!this.events()) return;
    const query = this.query();
    const result = await this.wiki.activity(this.workspaceId(), query);
    const shown = this.events();
    // Trocou de filtro ou de página no meio: a carga dela já traz tudo.
    if (!result.data || !shown || JSON.stringify(query) !== JSON.stringify(this.query())) return;
    const known = new Set(shown.map((event) => event.id));
    const fresh = result.data.filter((event) => !known.has(event.id));
    if (fresh.length) this.events.set([...fresh, ...shown]);
  }

  private query() {
    const pageId = this.pageId();
    return pageId ? { pageId, limit: PAGE_SIZE } : { category: this.category(), limit: PAGE_SIZE };
  }

  private async load(workspaceId: string): Promise<void> {
    this.events.set(null);
    this.diffs.set({});
    const result = await this.wiki.activity(workspaceId, this.query());
    if (result.error !== undefined) {
      this.events.set([]);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.events.set(result.data);
    this.hasMore.set(result.data.length === PAGE_SIZE);
  }
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}
