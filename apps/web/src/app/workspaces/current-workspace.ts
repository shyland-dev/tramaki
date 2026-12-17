import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { type Permission, type WorkspaceAccess, type WorkspaceChange } from '@tramaki/shared';
import { WorkspaceService, type WorkspaceDetail } from './workspace.service';
import { openLiveChannel } from '../live/live-channel';
import { I18n } from '../i18n/i18n';

/** Workspace aberto em /w/:slug. Fornecido pelo layout; as telas filhas injetam. */
@Injectable()
export class CurrentWorkspace {
  private readonly i18n = inject(I18n);
  private readonly service = inject(WorkspaceService);

  readonly detail = signal<WorkspaceDetail | null>(null);
  /** Só muda ao trocar de workspace, não a cada recarga do `detail`. */
  readonly id = computed(() => this.detail()?.id ?? null);
  readonly access = signal<WorkspaceAccess | null>(null);
  readonly error = signal<string | null>(null);
  /** Último space aberto na aba Páginas, para voltar a ele ao trocar de aba. */
  readonly lastSpaceId = signal<string | null>(null);
  /** A seção aberta usa a altura toda no celular (grafo do Mapa): sem banner e sem rolagem. */
  readonly fullHeight = signal(false);
  readonly role = computed(() => this.access()?.role ?? null);
  /** O papel só vê o que foi publicado (ADR 0031): sem rascunhos, mapa, atividade nem aprovações. */
  readonly publishedOnly = computed(() => !!this.access() && !this.can('staging:read'));

  /**
   * Avisos de mudança do server (SSE, #162): um contador por categoria. As telas leem o contador
   * da categoria que mostram dentro do effect que carrega os dados, e recarregam quando ele sobe.
   */
  readonly changes: Record<WorkspaceChange, ReturnType<typeof signal<number>>> = {
    pages: signal(0),
    members: signal(0),
    promotions: signal(0),
    revisions: signal(0),
    workspace: signal(0),
    comments: signal(0),
  };

  /** Sobe com qualquer mudança (ex.: a tela de atividade). */
  readonly anyChange = computed(() =>
    Object.values(this.changes).reduce((sum, count) => sum + count(), 0),
  );

  /**
   * Escuta os avisos do workspace. Devolve a função que fecha.
   * Membros e dados do workspace estão no `detail`, então essas categorias recarregam aqui mesmo.
   */
  listen(workspaceId: string): () => void {
    return openLiveChannel({
      url: `/api/workspaces/${workspaceId}/events`,
      event: 'change',
      onChange: (change) => {
        this.changes[change as WorkspaceChange]?.update((n) => n + 1);
        if (change === 'members' || change === 'workspace') void this.refresh();
      },
      onResync: () => {
        for (const count of Object.values(this.changes)) count.update((n) => n + 1);
        void this.refresh();
      },
    });
  }

  /** Permissões que valem neste workspace, já sem o que os admins tiraram do papel (ADR 0031). */
  can(permission: Permission): boolean {
    return this.access()?.permissions.includes(permission) ?? false;
  }

  async load(slug: string): Promise<void> {
    this.error.set(null);
    // untracked: o layout chama isto num effect, que não pode depender do detail que ele mesmo grava.
    if (untracked(this.detail)?.slug !== slug) this.lastSpaceId.set(null);
    const detail = await this.service.bySlug(slug);
    if (detail.error !== undefined) {
      this.detail.set(null);
      this.error.set(this.i18n.t().workspace.notFound);
      return;
    }
    const access = await this.service.access(detail.data.id);
    this.detail.set(detail.data);
    this.access.set(access.data ?? null);
  }

  /** Recarrega membros e convites depois de uma mudança. */
  async refresh(): Promise<void> {
    const slug = this.detail()?.slug;
    if (slug) await this.load(slug);
  }
}
