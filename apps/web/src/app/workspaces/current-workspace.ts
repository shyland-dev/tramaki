import { Injectable, computed, inject, signal } from '@angular/core';
import { can, type Permission, type WorkspaceAccess } from '@tramaki/shared';
import { WorkspaceService, type WorkspaceDetail } from './workspace.service';

/** Workspace aberto em /w/:slug. Fornecido pelo layout; as telas filhas injetam. */
@Injectable()
export class CurrentWorkspace {
  private readonly service = inject(WorkspaceService);

  readonly detail = signal<WorkspaceDetail | null>(null);
  readonly access = signal<WorkspaceAccess | null>(null);
  readonly error = signal<string | null>(null);
  readonly role = computed(() => this.access()?.role ?? null);

  can(permission: Permission): boolean {
    return can(this.role(), permission);
  }

  async load(slug: string): Promise<void> {
    this.error.set(null);
    const detail = await this.service.bySlug(slug);
    if (detail.error !== undefined) {
      this.detail.set(null);
      this.error.set('Workspace não encontrado ou você não é membro.');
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
