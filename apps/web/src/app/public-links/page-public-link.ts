import {
  ChangeDetectionStrategy,
  Component,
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
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SnackbarService,
  TooltipDirective,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import type { PagePublicLink as PageLink, PublicLink } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { injectRevoke } from './revoke-link';

/** Link público da página (ADR 0041): só aparece quando o admin permite e a página pode ter um. */
@Component({
  selector: 'app-page-public-link',
  imports: [
    ButtonComponent,
    DialogComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    TooltipDirective,
  ],
  template: `
    @let t = i18n.t().publicLinks;
    @if (state(); as item) {
      @if (item.available) {
        <button
          shyButton
          type="button"
          [variant]="item.link ? 'soft' : 'outline'"
          [intent]="item.link ? 'primary' : 'neutral'"
          class="tramaki-compact"
          [shyTooltip]="item.link ? t.onHint : t.hint"
          (click)="open()"
        >
          <shy-icon slot="start" name="link-45deg" />
          <span class="tramaki-wide-label">{{ t.page }}</span>
        </button>
      }
    }

    <ng-template #dialog let-ref="overlayRef">
      <shy-dialog
        [heading]="t.page"
        size="md"
        [closeLabel]="i18n.t().common.close"
        (dismissed)="ref.close()"
      >
        @if (state()?.link; as link) {
          <div class="body">
            <shy-form-field [label]="t.url">
              <input shyInput readonly [value]="url(link)" (focus)="selectAll($event)" />
            </shy-form-field>
            <p class="muted shy-small">{{ t.help }}</p>
            <p class="muted shy-small">{{ t.by(link.createdBy, i18n.date(link.createdAt)) }}</p>
          </div>
        } @else {
          <p class="muted">{{ t.none }}</p>
        }
        <div slot="footer" class="footer">
          @if (state()?.link; as link) {
            <button
              shyButton
              type="button"
              variant="outline"
              intent="danger"
              [disabled]="busy()"
              (click)="revoke()"
            >
              <shy-icon slot="start" name="x-circle" />
              {{ t.revoke }}
            </button>
            <button shyButton type="button" (click)="copy(link)">
              <shy-icon slot="start" name="clipboard" />
              {{ i18n.t().members.copyLink }}
            </button>
          } @else {
            <button shyButton type="button" [loading]="busy()" (click)="create()">
              <shy-icon slot="start" name="link-45deg" />
              {{ t.create }}
            </button>
          }
        </div>
      </shy-dialog>
    </ng-template>
  `,
  styles: `
    .body {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-2);
    }

    .muted {
      margin-block-start: 0;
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
export class PagePublicLink {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly current = inject(CurrentWorkspace);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  private readonly askAndRevoke = injectRevoke();

  readonly pageId = input.required<string>();
  readonly title = input.required<string>();

  protected readonly state = signal<PageLink | null>(null);
  protected readonly busy = signal(false);
  private readonly dialog = viewChild.required<TemplateRef<ShyOverlayContext>>('dialog');
  private ref: ShyOverlayRef<unknown> | null = null;

  constructor() {
    effect(() => {
      const workspaceId = this.current.id();
      const pageId = this.pageId();
      this.current.changes.pages(); // SSE (#162): outra pessoa criou ou revogou
      this.current.changes.workspace(); // o admin permitiu ou bloqueou
      this.current.changes.promotions(); // a página acabou de ser publicada
      if (workspaceId) untracked(() => void this.load(workspaceId, pageId));
    });
  }

  protected open(): void {
    this.ref = this.dialogs.open(this.dialog(), { ariaLabel: this.i18n.t().publicLinks.page });
  }

  protected url({ token }: PublicLink): string {
    return `${location.origin}/s/${token}`;
  }

  protected selectAll(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  protected async copy(link: PublicLink): Promise<void> {
    const t = this.i18n.t().members;
    try {
      await navigator.clipboard.writeText(this.url(link));
      this.snackbar.show(t.linkCopied, { intent: 'success' });
    } catch {
      this.snackbar.show(t.copyFailed, { intent: 'warning' });
    }
  }

  protected async create(): Promise<void> {
    const workspaceId = this.current.id();
    if (!workspaceId || this.busy()) return;
    this.busy.set(true);
    const result = await this.wiki.createPublicLink(workspaceId, this.pageId());
    this.busy.set(false);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    else this.state.set(result.data);
  }

  protected async revoke(): Promise<void> {
    const workspaceId = this.current.id();
    if (!workspaceId) return;
    const pageId = this.pageId();
    this.ref?.close();
    if (await this.askAndRevoke(workspaceId, pageId, this.title()))
      await this.load(workspaceId, pageId);
  }

  private async load(workspaceId: string, pageId: string): Promise<void> {
    const result = await this.wiki.publicLink(workspaceId, pageId);
    if (this.pageId() === pageId) this.state.set(result.data ?? null);
  }
}
