import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  CardComponent,
  EmptyStateComponent,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { slugify, workspaceSlugSchema } from '@tramaki/shared';
import { AdminService } from '../admin/admin.service';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WorkspaceService, type WorkspaceSummary } from '../workspaces/workspace.service';
import { I18n } from '../i18n/i18n';

// Início: workspaces do usuário e criação de um novo.
@Component({
  selector: 'app-home',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    AlertComponent,
    ButtonComponent,
    CardComponent,
    EmptyStateComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './home.html',
  styleUrl: './home.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  private readonly workspaces = inject(WorkspaceService);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationsService);
  protected readonly auth = inject(AuthService);
  protected readonly admin = inject(AdminService);
  protected readonly i18n = inject(I18n);

  protected readonly list = signal<WorkspaceSummary[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly showForm = signal(false);
  protected readonly empty = computed(() => this.list()?.length === 0);

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    slug: [
      '',
      [
        Validators.required,
        (c: { value: string }) =>
          workspaceSlugSchema.safeParse(c.value).success ? null : { slug: true },
      ],
    ],
  });
  /** O slug acompanha o nome até a pessoa editá-lo. */
  private slugEdited = false;

  constructor() {
    // Recarrega ao vivo: convite aceito, saída do workspace ou troca de papel.
    effect(() => {
      this.notifications.changes();
      untracked(() => void this.load());
    });
    this.form.controls.name.valueChanges.subscribe((name) => {
      if (!this.slugEdited) this.form.controls.slug.setValue(slugify(name));
    });
  }

  /** Primeira letra do nome, para o monograma do card. */
  protected initial(name: string): string {
    return name.trim().charAt(0).toUpperCase() || 'W';
  }

  protected onSlugInput(): void {
    this.slugEdited = true;
  }

  private async load(): Promise<void> {
    const result = await this.workspaces.list();
    if (result.error !== undefined) this.loadError.set(result.error);
    else this.list.set(result.data);
  }

  protected async create(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    const { name, slug } = this.form.getRawValue();
    const result = await this.workspaces.create(name.trim(), slug);
    this.creating.set(false);
    if (result.error !== undefined) {
      this.createError.set(result.error);
      return;
    }
    await this.router.navigate(['/w', result.data.slug]);
  }
}
