import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogComponent,
  DialogService,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SegmentedComponent,
  SegmentedItemComponent,
  SelectComponent,
  type ShyOverlayContext,
  type ShyOverlayRef,
  type ShySelectOption,
  SnackbarService,
  SwitchComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  GIT_WORKSPACE_SCOPE,
  type GitProvider,
  type GitPublishing,
  type GitRepositoryOption,
  type GitTargetSettings,
  type GitTargetView,
  INTEGRATION_LABELS,
  type Space,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';

const ICONS: Record<GitProvider, string> = { github: 'github', gitlab: 'gitlab', bitbucket: 'git' };
/** Nome do PR em cada provedor (igual nos dois idiomas). */
const PULLS: Record<GitProvider, string> = {
  github: 'pull request',
  gitlab: 'merge request',
  bitbucket: 'pull request',
};

/** "Publicar no Git" (ADR 0032), na aba Integrações: para onde o Publicado é enviado. Só para admins. */
@Component({
  selector: 'app-git-publish',
  imports: [
    FormsModule,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    DialogComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    SegmentedComponent,
    SegmentedItemComponent,
    SelectComponent,
    SwitchComponent,
    TooltipDirective,
  ],
  templateUrl: './git-publish.html',
  styleUrl: './git-publish.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GitPublish {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly current = inject(CurrentWorkspace);

  protected readonly icons = ICONS;
  protected readonly pulls = PULLS;
  protected readonly view = signal<GitPublishing | null>(null);
  protected readonly busy = signal(false);

  private readonly spaces = signal<Space[]>([]);
  /** O que ainda não tem destino: o workspace inteiro e cada space. */
  protected readonly scopes = computed<ShySelectOption[]>(() => {
    const taken = new Set(
      this.view()?.targets.map((target) => target.spaceId ?? GIT_WORKSPACE_SCOPE),
    );
    const t = this.i18n.t().git;
    return [
      { value: GIT_WORKSPACE_SCOPE, label: t.wholeWorkspace },
      ...this.spaces().map((space) => ({ value: space.id, label: t.space(space.name) })),
    ].filter((option) => !taken.has(option.value));
  });

  // Formulário do destino.
  private readonly formDialog = viewChild.required<TemplateRef<ShyOverlayContext>>('formDialog');
  private formRef: ShyOverlayRef<unknown> | null = null;
  protected readonly editing = signal<GitTargetView | null>(null);
  protected readonly scope = signal<string>(GIT_WORKSPACE_SCOPE);
  protected readonly form = signal<GitTargetSettings>(this.blank('github'));
  protected readonly formError = signal<string | null>(null);
  protected readonly repositories = signal<GitRepositoryOption[] | null>(null);
  protected readonly providerOptions = computed<ShySelectOption[]>(() =>
    (this.view()?.providers ?? []).map(({ provider, account }) => ({
      value: provider,
      label: `${INTEGRATION_LABELS[provider]} (${account})`,
    })),
  );
  protected readonly repositoryOptions = computed<ShySelectOption[]>(() => {
    const names = (this.repositories() ?? []).map(({ name }) => name);
    // Editando um destino cujo repositório saiu da conexão: continua aparecendo.
    const { repository } = this.form();
    if (repository && !names.includes(repository)) names.unshift(repository);
    return names.map((name) => ({ value: name, label: name }));
  });
  protected readonly wholeWorkspace = computed(() => this.scope() === GIT_WORKSPACE_SCOPE);
  /** A configuração leva conteúdo de space restrito para quem tem acesso ao repositório. */
  protected readonly exposes = computed(() =>
    this.wholeWorkspace()
      ? this.form().includeRestricted
      : !!this.spaces().find((space) => space.id === this.scope())?.restricted,
  );
  protected readonly example = computed(() => {
    const t = this.i18n.t().git;
    const { directory, layout } = this.form();
    const page = `${t.examplePage}/${t.exampleSubpage}`;
    return [
      directory.trim().replace(/^\/+|\/+$/g, ''),
      this.wholeWorkspace() ? t.exampleSpace : '',
      layout === 'directories' ? `${page}/README.md` : `${page}.md`,
    ]
      .filter(Boolean)
      .join('/');
  });

  constructor() {
    effect(() => {
      const id = this.current.detail()?.id;
      this.current.changes.workspace(); // ao vivo: andamento do envio
      if (id) void this.load(id);
    });
  }

  protected name(target: GitTargetView): string {
    const t = this.i18n.t().git;
    return target.spaceId ? t.space(target.spaceName ?? '') : t.wholeWorkspace;
  }

  protected dateTime(iso: string): string {
    return this.i18n.date(iso, { dateStyle: 'short', timeStyle: 'short' });
  }

  protected set(values: Partial<GitTargetSettings>): void {
    this.form.update((form) => ({ ...form, ...values }));
  }

  protected open(target: GitTargetView | null): void {
    const provider = target?.provider ?? this.view()?.providers[0]?.provider;
    if (!provider) return;
    this.editing.set(target);
    this.formError.set(null);
    this.scope.set(
      target
        ? (target.spaceId ?? GIT_WORKSPACE_SCOPE)
        : String(this.scopes()[0]?.value ?? GIT_WORKSPACE_SCOPE),
    );
    this.form.set(
      target
        ? {
            provider,
            repository: target.repository,
            branch: target.branch,
            directory: target.directory,
            layout: target.layout,
            mode: target.mode,
            includeRestricted: target.includeRestricted,
          }
        : this.blank(provider),
    );
    void this.loadRepositories(provider);
    const t = this.i18n.t().git;
    this.formRef = this.dialogs.open(this.formDialog(), {
      ariaLabel: target ? t.editTitle : t.addTitle,
    });
  }

  protected close(): void {
    this.formRef?.close();
    this.formRef = null;
  }

  protected pickProvider(provider: GitProvider): void {
    if (provider === this.form().provider) return;
    this.set({ provider, repository: '', branch: '' });
    void this.loadRepositories(provider);
  }

  /** A branch padrão do repositório já vem preenchida. */
  protected pickRepository(repository: string): void {
    if (repository === this.form().repository) return;
    const found = this.repositories()?.find(({ name }) => name === repository);
    this.set({ repository, ...(found && { branch: found.defaultBranch }) });
  }

  protected async save(): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id || this.busy()) return;
    this.busy.set(true);
    this.formError.set(null);
    const result = await this.wiki.saveGitTarget(id, this.scope(), this.form());
    this.busy.set(false);
    if (result.error !== undefined) {
      this.formError.set(result.error);
      return;
    }
    this.view.set(result.data);
    this.close();
    this.snackbar.show(this.i18n.t().git.saved, { intent: 'success' });
  }

  protected async sync(target: GitTargetView): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    this.busy.set(true);
    const result = await this.wiki.syncGitTarget(id, target.spaceId ?? GIT_WORKSPACE_SCOPE);
    this.busy.set(false);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    else this.view.set(result.data);
  }

  protected async remove(target: GitTargetView): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.git.removeTitle(this.name(target)),
      message: t.git.removeMessage(target.repository),
      confirmLabel: t.git.remove,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    this.busy.set(true);
    const result = await this.wiki.removeGitTarget(id, target.spaceId ?? GIT_WORKSPACE_SCOPE);
    this.busy.set(false);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    else this.view.set(result.data);
  }

  private blank(provider: GitProvider): GitTargetSettings {
    return {
      provider,
      repository: '',
      branch: '',
      directory: '',
      layout: 'directories',
      mode: 'commit',
      includeRestricted: false,
    };
  }

  private async load(workspaceId: string): Promise<void> {
    const [view, spaces] = await Promise.all([
      this.wiki.gitPublishing(workspaceId),
      this.wiki.listSpaces(workspaceId),
    ]);
    // Falhou: mantém o que está na tela; o próximo aviso ao vivo tenta de novo.
    if (view.data) this.view.set(view.data);
    if (spaces.data) this.spaces.set(spaces.data);
  }

  private async loadRepositories(provider: GitProvider): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    this.repositories.set(null);
    const result = await this.wiki.gitRepositories(id, provider);
    if (provider !== this.form().provider) return;
    if (result.error !== undefined) this.formError.set(this.i18n.t().git.repositoriesFailed);
    this.repositories.set(result.data ?? []);
  }
}
