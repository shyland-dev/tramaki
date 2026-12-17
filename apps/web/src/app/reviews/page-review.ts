import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  type TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import {
  ButtonComponent,
  DialogComponent,
  DialogService,
  IconComponent,
  SelectComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
  type ShySelectOption,
} from '@shyland-dev/ui';
import {
  REVIEW_MONTHS,
  type PageReview as Review,
  type PageReviewInput,
  type SpacePerson,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';

const NONE = 'none';

/** Responsável e prazo de revisão (ADR 0039): a linha abaixo do título e o diálogo (`open()`). */
@Component({
  selector: 'app-page-review',
  imports: [ButtonComponent, DialogComponent, IconComponent, SelectComponent, TooltipDirective],
  template: `
    @let t = i18n.t().review;
    @let c = i18n.t().common;
    @if (review(); as item) {
      <p class="line shy-small" [class.overdue]="item.overdue">
        <shy-icon [name]="item.overdue ? 'calendar-x' : 'calendar-check'" />
        <span>{{ summary(item) }}</span>
        @if (item.overdue && canFinish()) {
          <button
            shyButton
            type="button"
            size="sm"
            variant="soft"
            class="tramaki-compact"
            [shyTooltip]="t.done"
            [disabled]="busy()"
            (click)="finish()"
          >
            <shy-icon slot="start" name="patch-check" />
            <span class="tramaki-wide-label">{{ t.done }}</span>
          </button>
        }
      </p>
    }

    <ng-template #dialog let-ref="overlayRef">
      <shy-dialog [heading]="t.title" size="md" [closeLabel]="c.close" (dismissed)="ref.close()">
        <form id="review-form" class="form" (submit)="save($event)">
          <span class="shy-small" aria-hidden="true">{{ t.owner }}</span>
          <shy-select [label]="t.owner" [options]="ownerOptions()" [(value)]="owner" />
          <span class="shy-small" aria-hidden="true">{{ t.every }}</span>
          <shy-select
            [label]="t.every"
            [options]="monthOptions()"
            [disabled]="owner() === none"
            [(value)]="months"
          />
          <p class="shy-small help">{{ t.help }}</p>
          @if (review()?.reviewed; as reviewed) {
            <p class="shy-small help">{{ t.last(i18n.date(reviewed.at), reviewed.by) }}</p>
          }
        </form>
        <div slot="footer" class="footer">
          @if (review()?.months) {
            <button
              shyButton
              type="button"
              variant="outline"
              intent="neutral"
              [disabled]="busy()"
              (click)="finish()"
            >
              <shy-icon slot="start" name="patch-check" />
              {{ t.done }}
            </button>
          }
          <button shyButton type="submit" form="review-form" [disabled]="busy()">
            {{ t.save }}
          </button>
        </div>
      </shy-dialog>
    </ng-template>
  `,
  styles: `
    .line {
      display: flex;
      align-items: center;
      column-gap: var(--tramaki-icon-gap);
      margin-block-start: var(--shy-space-1);
      margin-block-end: 0;
      color: var(--shy-color-text-muted);
    }

    .line > shy-icon,
    .line button {
      flex-shrink: 0;
    }

    .overdue {
      color: var(--shy-color-warning-text);
    }

    .overdue button {
      margin-inline-start: var(--shy-space-2);
    }

    .form {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-2);
    }

    .help {
      margin-block-start: var(--shy-space-1);
      margin-block-end: 0;
      color: var(--shy-color-text-muted);
    }

    .footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      column-gap: var(--shy-space-2);
      row-gap: var(--shy-space-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageReview {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly current = inject(CurrentWorkspace);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  private readonly user = inject(AuthService).user;

  readonly pageId = input.required<string>();
  readonly spaceId = input.required<string>();

  protected readonly none = NONE;
  protected readonly review = signal<Review | null>(null);
  protected readonly busy = signal(false);
  protected readonly owner = signal<unknown>(NONE);
  protected readonly months = signal<unknown>(NONE);
  private readonly people = signal<SpacePerson[]>([]);
  private readonly dialog = viewChild.required<TemplateRef<ShyOverlayContext>>('dialog');
  private ref: ShyOverlayRef<unknown> | null = null;

  protected readonly canFinish = computed(
    () => this.current.can('staging:write') || this.review()?.owner?.id === this.user()?.id,
  );
  protected readonly ownerOptions = computed<ShySelectOption[]>(() => [
    { value: NONE, label: this.i18n.t().review.noOwner },
    ...this.people().map(({ id, name }) => ({ value: id, label: name })),
  ]);
  protected readonly monthOptions = computed<ShySelectOption[]>(() => [
    { value: NONE, label: this.i18n.t().review.noDate },
    ...REVIEW_MONTHS.map((months) => ({
      value: String(months),
      label: this.i18n.t().review.months(months),
    })),
  ]);

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      this.current.changes.pages(); // SSE (#162): outra pessoa mudou o responsável ou revisou
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId));
    });
  }

  async open(): Promise<void> {
    const workspaceId = this.current.id();
    if (!workspaceId) return;
    const review = this.review();
    this.owner.set(review?.owner?.id ?? NONE);
    this.months.set(review?.months ? String(review.months) : NONE);
    const people = await this.wiki.spacePeople(workspaceId, this.spaceId());
    this.people.set(people.data ?? []);
    this.ref = this.dialogs.open(this.dialog(), { ariaLabel: this.i18n.t().review.title });
  }

  protected summary({ owner, dueAt, overdue }: Review): string {
    const t = this.i18n.t().review;
    const who = owner ? t.ownedBy(owner.name) : t.ownerGone;
    if (!dueAt) return who;
    const date = this.i18n.date(dueAt);
    return `${overdue ? t.overdueSince(date) : t.due(date)} · ${who}`;
  }

  protected save(event: Event): Promise<void> {
    event.preventDefault();
    const owner = this.owner();
    const months = this.months();
    const ownerId = typeof owner === 'string' && owner !== NONE ? owner : null;
    const input: PageReviewInput = {
      ownerId,
      months: REVIEW_MONTHS.find((value) => ownerId && String(value) === months) ?? null,
    };
    return this.send((workspaceId) => this.wiki.setReview(workspaceId, this.pageId(), input));
  }

  protected finish(): Promise<void> {
    return this.send((workspaceId) => this.wiki.finishReview(workspaceId, this.pageId()));
  }

  private async send(
    request: (workspaceId: string) => ReturnType<WikiService['review']>,
  ): Promise<void> {
    const workspaceId = this.current.id();
    if (!workspaceId || this.busy()) return;
    this.busy.set(true);
    const result = await request(workspaceId);
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.review.set(result.data.review);
    this.ref?.close();
    this.snackbar.show(this.i18n.t().review.saved, { intent: 'success' });
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    const result = await this.wiki.review(workspaceId, pageId);
    if (this.pageId() === pageId) this.review.set(result.data?.review ?? null);
  }
}
