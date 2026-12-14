import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import { PROMOTION_STATUS_LABELS, type PromotionDetail as Detail } from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { RevisionDiffView } from '../revisions/revision-diff';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { STATUS_INTENTS, formatDate } from './promotion-format';

type Decision = 'approve' | 'reject' | 'cancel';

// /w/:slug/publish/:promotionId: o "pull request" da página. Mostra o que muda na Produção e, para
// revisores, aprovar ou recusar com um comentário.
@Component({
  selector: 'app-promotion-detail',
  imports: [
    FormsModule,
    RouterLink,
    RevisionDiffView,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './promotion-detail.html',
  styleUrl: './promotion-detail.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PromotionDetail {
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
  protected comment = '';
  protected readonly labels = PROMOTION_STATUS_LABELS;
  protected readonly intents = STATUS_INTENTS;

  protected readonly isOpen = computed(() => this.detail()?.status === 'open');
  protected readonly canDecide = computed(
    () => this.isOpen() && this.current.can('promotion:approve'),
  );
  /** Quem pediu pode desistir; revisores também (cancelar o pedido de outra pessoa). */
  protected readonly canCancel = computed(() => {
    const detail = this.detail();
    if (!detail || !this.isOpen()) return false;
    return detail.requestedBy.id === this.auth.user()?.id || this.current.can('promotion:approve');
  });

  constructor() {
    effect(() => {
      const workspaceId = this.current.detail()?.id;
      const promotionId = this.promotionId();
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
      const confirmed = await this.dialogs.confirm({
        title: 'Aprovar e publicar?',
        message: `A revisão #${detail.revision.number} de ${detail.pageTitle} passa a ser a versão oficial.`,
        confirmLabel: 'Aprovar e publicar',
        cancelLabel: 'Voltar',
      });
      if (!confirmed) return;
    }
    this.busy.set(decision);
    const result = await this.wiki.decidePromotion(workspaceId, detail.id, decision, {
      comment: this.comment.trim() || undefined,
    });
    this.busy.set(null);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      await this.load(workspaceId, detail.id);
      return;
    }
    this.detail.set(result.data);
    this.comment = '';
    const messages: Record<Decision, string> = {
      approve: `Publicado: a revisão #${detail.revision.number} está publicada.`,
      reject: 'Pedido recusado. A versão publicada continua como estava.',
      cancel: 'Pedido cancelado.',
    };
    this.snackbar.show(messages[decision], {
      intent: decision === 'approve' ? 'success' : 'info',
    });
  }

  private async load(workspaceId: string, promotionId: string): Promise<void> {
    const result = await this.wiki.promotion(workspaceId, promotionId);
    if (result.error !== undefined) {
      this.error.set(
        result.status === 404 ? 'Este pedido não existe ou não é deste workspace.' : result.error,
      );
      return;
    }
    this.error.set(null);
    this.detail.set(result.data);
  }
}
