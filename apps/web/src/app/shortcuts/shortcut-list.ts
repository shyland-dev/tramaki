import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@shyland-dev/ui';
import type { Shortcuts } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';

/** Páginas favoritas e recentes da pessoa neste workspace (ADR 0040). Sem nenhuma, não ocupa espaço. */
@Component({
  selector: 'app-shortcut-list',
  imports: [RouterLink, IconComponent],
  template: `
    @for (group of groups(); track group.key) {
      <details [open]="group.key === 'favorites'">
        <summary class="shy-small tramaki-touch">
          <shy-icon [name]="group.icon" />
          <span class="name">{{ i18n.t().shortcuts[group.key] }}</span>
          <shy-icon class="arrow" name="chevron-down" />
        </summary>
        <ul>
          @for (page of group.pages; track page.id) {
            <li>
              <a class="tramaki-touch" [routerLink]="link(page.id)">
                <span class="title">{{ page.title }}</span>
                <span class="space shy-small">{{ page.spaceName }}</span>
              </a>
            </li>
          }
        </ul>
      </details>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-2);
    }

    summary {
      display: flex;
      align-items: center;
      column-gap: var(--tramaki-icon-gap);
      min-block-size: var(--shy-size-control-sm);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      color: var(--shy-color-text-muted);
      font-weight: var(--shy-weight-bold);
      list-style-type: none;
      cursor: pointer;
    }

    summary::-webkit-details-marker {
      display: none;
    }

    .name {
      flex-grow: 1;
    }

    .arrow {
      transition-property: transform;
      transition-duration: var(--shy-duration-fast);
    }

    details[open] .arrow {
      transform: rotate(180deg);
    }

    @media (prefers-reduced-motion: reduce) {
      .arrow {
        transition-duration: var(--shy-duration-instant);
      }
    }

    ul {
      margin-block-start: 0;
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }

    a {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      column-gap: var(--shy-space-3);
      padding-block-start: var(--shy-space-2);
      padding-block-end: var(--shy-space-2);
      padding-inline-start: var(--shy-space-3);
      padding-inline-end: var(--shy-space-3);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      color: var(--shy-color-text);
      text-decoration-line: none;
    }

    @media (hover: hover) {
      a:hover {
        background-color: var(--shy-color-surface-raised);
      }
    }

    a:focus-visible,
    summary:focus-visible {
      outline-width: var(--shy-focus-ring-width);
      outline-style: solid;
      outline-color: var(--shy-color-focus);
      outline-offset: var(--shy-focus-ring-offset);
    }

    .title {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }

    .space {
      flex-shrink: 0;
      color: var(--shy-color-text-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShortcutList {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly current = inject(CurrentWorkspace);
  private readonly shortcuts = signal<Shortcuts>({ favorites: [], recent: [] });

  protected readonly groups = computed(() => {
    const { favorites, recent } = this.shortcuts();
    return [
      { key: 'favorites' as const, icon: 'star-fill', pages: favorites },
      { key: 'recent' as const, icon: 'clock-history', pages: recent },
    ].filter(({ pages }) => pages.length);
  });

  constructor() {
    effect(() => {
      const id = this.current.id();
      this.current.changes.pages(); // SSE (#162): página renomeada ou excluída
      if (id) untracked(() => void this.load(id));
    });
  }

  protected link(pageId: string): string[] {
    const path = ['/w', this.current.detail()?.slug ?? '', 'p', pageId];
    return this.current.publishedOnly() ? [...path, 'prod'] : path;
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.shortcuts(workspaceId);
    // Sem a lista (offline, por exemplo) a tela segue igual, só sem os atalhos.
    if (result.data && this.current.id() === workspaceId) this.shortcuts.set(result.data);
  }
}
