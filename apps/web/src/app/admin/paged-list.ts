import { computed, signal } from '@angular/core';
import type { AdminList } from '@tramaki/shared';
import type { Result } from '../workspaces/workspace.service';

/** Espera depois da última tecla antes de buscar. */
const SEARCH_DELAY_MS = 300;

/** Lista do /admin: busca com espera curta e "carregar mais". Vale só a resposta mais nova. */
export class PagedList<T extends { id: string }> {
  readonly items = signal<T[] | null>(null);
  readonly total = signal(0);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  readonly query = signal('');
  readonly hasMore = computed(() => (this.items()?.length ?? 0) < this.total());

  private request = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly fetch: (q: string, offset: number) => Promise<Result<AdminList<T>>>,
  ) {}

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), SEARCH_DELAY_MS);
  }

  async load(more = false): Promise<void> {
    const request = ++this.request;
    const before = more ? (this.items() ?? []) : [];
    this.loading.set(true);
    const result = await this.fetch(this.query().trim(), before.length);
    if (request !== this.request) return;
    this.loading.set(false);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.error.set(null);
    // Entrou alguém entre uma página e outra: a lista anda um item e o repetido sai.
    const known = new Set(before.map((item) => item.id));
    this.items.set([...before, ...result.data.items.filter((item) => !known.has(item.id))]);
    this.total.set(result.data.total);
  }

  replace(item: T): void {
    this.items.update((items) => items?.map((old) => (old.id === item.id ? item : old)) ?? null);
  }
}
