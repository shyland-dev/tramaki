import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { can, type Permission, type WorkspaceAccess, type WorkspaceChange } from '@tramaki/shared';
import { WorkspaceService, type WorkspaceDetail } from './workspace.service';
import { I18n } from '../i18n/i18n';

/** Workspace aberto em /w/:slug. Fornecido pelo layout; as telas filhas injetam. */
@Injectable()
export class CurrentWorkspace {
  private readonly i18n = inject(I18n);
  private readonly service = inject(WorkspaceService);

  readonly detail = signal<WorkspaceDetail | null>(null);
  readonly access = signal<WorkspaceAccess | null>(null);
  readonly error = signal<string | null>(null);
  /** Último space aberto na aba Páginas, para voltar a ele ao trocar de aba. */
  readonly lastSpaceId = signal<string | null>(null);
  /** A seção aberta usa a altura toda no celular (grafo do Mapa): sem banner e sem rolagem. */
  readonly fullHeight = signal(false);
  readonly role = computed(() => this.access()?.role ?? null);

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
  };

  /**
   * Abre o SSE do workspace. O EventSource reconecta sozinho; devolve a função que fecha.
   * Membros e dados do workspace estão no `detail`, então essas categorias recarregam aqui mesmo.
   */
  listen(workspaceId: string): () => void {
    if (typeof EventSource === 'undefined') return () => undefined;
    const source = new EventSource(`/api/workspaces/${workspaceId}/events`);
    source.addEventListener('change', (event) => {
      const change = (event as MessageEvent<string>).data as WorkspaceChange;
      this.changes[change]?.update((n) => n + 1);
      if (change === 'members' || change === 'workspace') void this.refresh();
    });
    return () => source.close();
  }

  can(permission: Permission): boolean {
    return can(this.role(), permission);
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
