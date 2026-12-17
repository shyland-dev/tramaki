import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  PROMOTION_STATUS_LABELS_BY_LOCALE,
  type PromotionDetail as Detail,
  type SpacePerson,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { RevisionDiffView } from '../revisions/revision-diff';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { MentionInput } from '../workspaces/mention-input';
import { MentionText } from '../workspaces/mention-text';
import { WikiService } from '../workspaces/wiki.service';
import { STATUS_INTENTS, formatDate } from './promotion-format';
import { I18n } from '../i18n/i18n';
import { usePageTitle } from '../page-title';

type Decision = 'approve' | 'reject' | 'cancel';

// /w/:slug/publish/:promotionId: o "pull request" da página. Mostra o que muda na Produção e, para
// revisores, aprovar ou recusar com um comentário.
@Component({
  selector: 'app-promotion-detail',
  imports: [
    RouterLink,
    RevisionDiffView,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    MentionInput,
    MentionText,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './promotion-detail.html',
  styleUrl: './promotion-detail.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PromotionDetail {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);

  /** Vem da rota (`withComponentInputBinding`). */
  readonly promotionId = input.required<string>();

  protected readonly detail = signal<Detail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal<Decision | null>(null);
  protected readonly comment = signal('');
  /** Quem vê o space da página: sugestões do `@` no comentário. */
  protected readonly people = signal<SpacePerson[]>([]);
  protected readonly labels = computed(() => PROMOTION_STATUS_LABELS_BY_LOCALE[this.i18n.locale()]);
  protected readonly intents = STATUS_INTENTS;

  protected readonly isOpen = computed(() => this.detail()?.status === 'open');
  protected readonly canDecide = computed(
    () => this.isOpen() && this.current.can('promotion:approve'),
  );
  /** O workspace exige outra pessoa para aprovar o pedido de quem está lendo (ADR 0031). */
  protected readonly needsOther = computed(
    () => this.canDecide() && !!this.detail()?.own && !this.current.can('promotion:approve-own'),
  );
  /** Quem pediu pode desistir; revisores também (cancelar o pedido de outra pessoa). */
  protected readonly canCancel = computed(() => {
    const detail = this.detail();
    if (!detail || !this.isOpen()) return false;
    return detail.requestedBy.id === this.auth.user()?.id || this.current.can('promotion:approve');
  });

  constructor() {
    usePageTitle(
      () => this.detail()?.pageTitle,
      () => this.i18n.t().workspace.tabs.approvals,
    );
    effect(() => {
      const workspaceId = this.current.id();
      const promotionId = this.promotionId();
      this.current.changes.promotions(); // ao vivo (#162): outra pessoa decidiu ou cancelou
      if (workspaceId) void this.load(workspaceId, promotionId);
    });
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  protected async decide(decision: Decision): Promise<void> {
    const workspaceId = this.current.detail()?.id;
    const detail = this.detail();
    if (!workspaceId || !detail || this.busy()) return;
    if (decision === 'approve') {
      const t = this.i18n.t().approvals;
      const confirmed = await this.dialogs.confirm({
        title: t.confirmTitle,
        message: t.confirmMessage(detail.revision.number, detail.pageTitle),
        confirmLabel: t.approve,
        cancelLabel: t.back2,
      });
      if (!confirmed) return;
    }
    this.busy.set(decision);
    const result = await this.wiki.decidePromotion(workspaceId, detail.id, decision, {
      comment: this.comment().trim() || undefined,
    });
    this.busy.set(null);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      await this.load(workspaceId, detail.id);
      return;
    }
    this.detail.set(result.data);
    this.comment.set('');
    const t = this.i18n.t().approvals;
    const messages: Record<Decision, string> = {
      approve: t.approved(detail.revision.number),
      reject: t.rejected,
      cancel: t.cancelled,
    };
    this.snackbar.show(messages[decision], {
      intent: decision === 'approve' ? 'success' : 'info',
    });
  }

  private async load(workspaceId: string, promotionId: string): Promise<void> {
    const result = await this.wiki.promotion(workspaceId, promotionId);
    if (result.error !== undefined) {
      this.error.set(result.status === 404 ? this.i18n.t().approvals.notFound : result.error);
      return;
    }
    this.error.set(null);
    this.detail.set(result.data);
    if (!this.canDecide() || this.people().length) return;
    const people = await this.wiki.spacePeople(workspaceId, result.data.spaceId);
    this.people.set(people.data ?? []);
  }
}
