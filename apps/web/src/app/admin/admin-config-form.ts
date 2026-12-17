import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  CardComponent,
  DialogService,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  SnackbarService,
} from '@shyland-dev/ui';
import {
  CONFIG_FIELDS,
  configProblems,
  type ConfigField,
  type ConfigGroupView,
  type ConfigValues,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { AdminService } from './admin.service';

/** Um grupo de credenciais. O que é secreto só entra: a tela mostra que está salvo, nunca o valor. */
@Component({
  selector: 'app-admin-config-form',
  imports: [
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    CardComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './admin-config-form.html',
  styleUrl: './admin-config-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminConfigForm {
  private readonly admin = inject(AdminService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly i18n = inject(I18n);

  readonly view = input.required<ConfigGroupView>();
  readonly changed = output<ConfigGroupView>();

  protected readonly fields = computed(() => CONFIG_FIELDS[this.view().group]);
  protected readonly values = linkedSignal<ConfigValues>(() => ({
    ...(this.view().group === 'smtp' && { port: '587', secure: 'false' }),
    ...this.view().values,
  }));
  /** Aberto para editar: desligado e já salvo começam fechados, para a tela não virar um paredão. */
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected label(field: ConfigField): string {
    return this.i18n.t().admin.config.fields[`${this.view().group}.${field.name}`] ?? field.name;
  }

  protected hint(field: ConfigField): string {
    const t = this.i18n.t().admin.config;
    if (field.secret && this.view().secrets.includes(field.name)) return t.secretSaved;
    return field.optional ? t.optional : '';
  }

  protected set(name: string, value: string): void {
    this.values.update((values) => ({ ...values, [name]: value }));
  }

  protected cancel(): void {
    // Descarta o digitado (inclusive segredos) e volta ao que está salvo.
    this.values.set({
      ...(this.view().group === 'smtp' && { port: '587', secure: 'false' }),
      ...this.view().values,
    });
    this.error.set(null);
    this.editing.set(false);
  }

  protected async save(): Promise<void> {
    const missing = this.missing();
    if (missing.length) {
      this.error.set(this.i18n.t().admin.config.missing(missing.join(', ')));
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const { group } = this.view();
    const result = await this.admin.saveConfig(group, this.values());
    this.saving.set(false);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.editing.set(false);
    this.changed.emit(result.data);
    const t = this.i18n.t().admin.config;
    this.snackbar.show(group === 'smtp' ? t.savedMail : t.saved, { intent: 'success' });
  }

  /** Nomes dos campos que faltam ou estão errados. Segredo já salvo conta como preenchido. */
  private missing(): string[] {
    const { group, secrets } = this.view();
    const values = { ...this.values() };
    for (const name of secrets) values[name] ||= 'salvo';
    const problems = configProblems(group, values);
    return this.fields()
      .filter((field) => problems.includes(field.name))
      .map((field) => this.label(field));
  }

  protected async remove(): Promise<void> {
    const t = this.i18n.t().admin.config;
    const { group } = this.view();
    const confirmed = await this.dialogs.confirm({
      title: t.removeTitle(t.groups[group].name),
      message: group === 'smtp' ? t.removeMailMessage : t.removeMessage,
      confirmLabel: t.remove,
      cancelLabel: this.i18n.t().common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    const result = await this.admin.removeConfig(group);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.editing.set(false);
    this.changed.emit(result.data);
  }
}
