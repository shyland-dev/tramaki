import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  type TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  CheckboxComponent,
  DialogComponent,
  DialogService,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SelectComponent,
  type ShyOverlayContext,
  type ShyOverlayRef,
  type ShySelectOption,
  SnackbarService,
  SwitchComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  MAX_WEBHOOKS,
  WEBHOOK_EVENTS,
  WEBHOOK_KINDS,
  type WebhookCreate,
  type WebhookEvent,
  type WebhookKind,
  type WebhookList,
  type WebhookView,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import type { Result } from '../workspaces/workspace.service';
import { WikiService } from '../workspaces/wiki.service';

const ICONS: Record<WebhookKind, string> = {
  slack: 'slack',
  discord: 'discord',
  teams: 'microsoft-teams',
  custom: 'link-45deg',
};

type WebhookForm = Omit<WebhookCreate, 'locale'>;

const BLANK: WebhookForm = {
  kind: 'slack',
  name: '',
  url: '',
  events: [...WEBHOOK_EVENTS],
  includeRestricted: false,
};

/** "Avisos externos" (ADR 0042), na aba Integrações, com o mesmo desenho do "Publicar no Git". */
@Component({
  selector: 'app-webhooks',
  imports: [
    FormsModule,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    CheckboxComponent,
    DialogComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    SelectComponent,
    SwitchComponent,
    TooltipDirective,
  ],
  templateUrl: './webhooks.html',
  styleUrl: './git-publish.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Webhooks {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly current = inject(CurrentWorkspace);

  protected readonly icons = ICONS;
  protected readonly events = WEBHOOK_EVENTS;
  protected readonly max = MAX_WEBHOOKS;
  protected readonly webhooks = signal<WebhookView[] | null>(null);
  protected readonly busy = signal(false);

  private readonly formDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('formDialog');
  private formRef: ShyOverlayRef<unknown> | null = null;
  protected readonly editing = signal<WebhookView | null>(null);
  protected readonly form = signal<WebhookForm>(BLANK);
  protected readonly formError = signal<string | null>(null);
  /** Chave da assinatura, logo depois de criar. */
  protected readonly secret = signal<string | null>(null);
  protected readonly ready = computed(() => {
    const { name, url, events } = this.form();
    return !!name.trim() && events.length > 0 && (!!this.editing() || !!url.trim());
  });
  protected readonly kindOptions = computed<ShySelectOption[]>(() =>
    WEBHOOK_KINDS.map((kind) => ({ value: kind, label: this.i18n.t().webhooks.kinds[kind] })),
  );

  constructor() {
    effect(() => {
      const id = this.current.id();
      this.current.changes.workspace(); // ao vivo: resultado das entregas
      if (id) untracked(() => void this.load(id));
    });
  }

  protected dateTime(iso: string): string {
    return this.i18n.date(iso, { dateStyle: 'short', timeStyle: 'short' });
  }

  protected eventsOf({ events }: WebhookView): string {
    return events.map((event) => this.i18n.t().webhooks.eventShort[event]).join(', ');
  }

  protected errorOf({ error, httpStatus }: WebhookView): string {
    const { errors } = this.i18n.t().webhooks;
    if (!error) return '';
    return error === 'rejected' ? errors.rejected(httpStatus ?? 0) : errors[error];
  }

  protected set(values: Partial<WebhookForm>): void {
    this.form.update((form) => ({ ...form, ...values }));
  }

  protected toggle(event: WebhookEvent, on: boolean): void {
    const { events } = this.form();
    this.set({ events: WEBHOOK_EVENTS.filter((e) => (e === event ? on : events.includes(e))) });
  }

  protected open(item: WebhookView | null): void {
    this.editing.set(item);
    this.secret.set(null);
    this.formError.set(null);
    this.form.set(
      item
        ? {
            kind: item.kind,
            name: item.name,
            url: '',
            events: item.events,
            includeRestricted: item.includeRestricted,
          }
        : BLANK,
    );
    const t = this.i18n.t().webhooks;
    this.formRef = this.dialogs.open(this.formDialog(), {
      ariaLabel: item ? t.editTitle : t.addTitle,
    });
  }

  protected close(): void {
    this.formRef?.close();
    this.formRef = null;
    this.secret.set(null);
  }

  protected async save(): Promise<void> {
    const id = this.current.id();
    if (!id || this.busy() || !this.ready()) return;
    const { kind, url, ...fields } = this.form();
    const input = { ...fields, locale: this.i18n.locale() };
    const editing = this.editing();
    this.busy.set(true);
    this.formError.set(null);
    const result = editing
      ? await this.wiki.updateWebhook(id, editing.id, {
          ...input,
          ...(url.trim() && { url: url.trim() }),
        })
      : await this.wiki.createWebhook(id, { ...input, kind, url: url.trim() });
    this.busy.set(false);
    if (result.error !== undefined) {
      this.formError.set(result.error);
      return;
    }
    this.webhooks.set(result.data.webhooks);
    if (result.data.secret) this.secret.set(result.data.secret);
    else this.close();
    this.snackbar.show(this.i18n.t().webhooks.saved, { intent: 'success' });
  }

  protected async test(item: WebhookView): Promise<void> {
    const list = await this.run((id) => this.wiki.testWebhook(id, item.id));
    const tested = list?.webhooks.find(({ id }) => id === item.id);
    if (!tested) return;
    this.snackbar.show(tested.error ? this.errorOf(tested) : this.i18n.t().webhooks.testOk, {
      intent: tested.error ? 'danger' : 'success',
    });
  }

  protected async remove(item: WebhookView): Promise<void> {
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.webhooks.removeTitle,
      message: t.webhooks.removeMessage(item.name),
      confirmLabel: t.webhooks.remove,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (confirmed) await this.run((id) => this.wiki.removeWebhook(id, item.id));
  }

  protected async copy(key: string): Promise<void> {
    const t = this.i18n.t();
    try {
      await navigator.clipboard.writeText(key);
      this.snackbar.show(t.webhooks.secretCopied, { intent: 'success' });
    } catch {
      this.snackbar.show(t.members.copyFailed, { intent: 'warning' });
    }
  }

  private async run(
    request: (workspaceId: string) => Promise<Result<WebhookList>>,
  ): Promise<WebhookList | null> {
    const id = this.current.id();
    if (!id) return null;
    this.busy.set(true);
    const result = await request(id);
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return null;
    }
    this.webhooks.set(result.data.webhooks);
    return result.data;
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.webhooks(workspaceId);
    if (result.data) this.webhooks.set(result.data.webhooks);
  }
}
