import { ChangeDetectionStrategy, Component, input, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, TooltipDirective } from '@shyland-dev/ui';
import { I18n } from '../i18n/i18n';
import type { Messages } from '../i18n/pt-br';

export type PageViewKind = 'staging' | 'production' | 'history';

type ViewText = Messages['production'];

const VIEWS: {
  kind: PageViewKind;
  label: (t: ViewText) => string;
  hint: (t: ViewText) => string;
  icon: string;
  path: string[];
}[] = [
  {
    kind: 'staging',
    label: (t) => t.draft,
    hint: (t) => t.draftHint,
    icon: 'pencil-square',
    path: [],
  },
  {
    kind: 'production',
    label: (t) => t.published,
    hint: (t) => t.publishedHint,
    icon: 'globe2',
    path: ['prod'],
  },
  {
    kind: 'history',
    label: (t) => t.history,
    hint: (t) => t.historyHint,
    icon: 'list-ol',
    path: ['history'],
  },
];

// As três visões de uma página: o rascunho em edição, a versão oficial e o histórico de revisões.
// No celular ficam só os ícones (o nome vai no title e para leitor de tela).
@Component({
  selector: 'app-page-views',
  imports: [RouterLink, IconComponent, TooltipDirective],
  template: `
    @let t = i18n.t().production;
    <nav class="views" [attr.aria-label]="t.views">
      @for (view of views; track view.kind) {
        <a
          [routerLink]="['/w', workspaceSlug(), 'p', pageId(), ...view.path]"
          [class.active]="active() === view.kind"
          [attr.aria-current]="active() === view.kind ? 'page' : null"
          [shyTooltip]="view.hint(t)"
        >
          <shy-icon [name]="view.icon" />
          <span class="tramaki-wide-label">{{ view.label(t) }}</span>
        </a>
      }
    </nav>
  `,
  styles: `
    .views {
      display: inline-flex;
      flex-wrap: wrap;
      column-gap: var(--shy-space-1);
      row-gap: var(--shy-space-1);
      padding-block-start: var(--shy-space-1);
      padding-block-end: var(--shy-space-1);
      padding-inline-start: var(--shy-space-1);
      padding-inline-end: var(--shy-space-1);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
      background-color: var(--shy-color-surface-sunken);
    }

    a {
      display: inline-flex;
      align-items: center;
      column-gap: var(--shy-space-2);
      min-block-size: var(--shy-size-control-sm);
      padding-inline-start: var(--shy-space-3);
      padding-inline-end: var(--shy-space-3);
      border-start-start-radius: var(--shy-radius-sm);
      border-start-end-radius: var(--shy-radius-sm);
      border-end-start-radius: var(--shy-radius-sm);
      border-end-end-radius: var(--shy-radius-sm);
      color: var(--shy-color-text-muted);
      font-size: var(--shy-text-sm);
      text-decoration-line: none;
    }

    /* Toque: alvo mínimo da lib (~44 px), também no modo só ícone. */
    @media (pointer: coarse) {
      a {
        justify-content: center;
        min-inline-size: var(--shy-size-touch-target);
        min-block-size: var(--shy-size-touch-target);
      }
    }

    @media (hover: hover) {
      a:hover {
        color: var(--shy-color-text);
      }
    }

    a.active {
      background-color: var(--shy-color-primary-soft);
      color: var(--shy-color-on-primary-soft);
      font-weight: 600;
    }

    a:focus-visible {
      outline-width: var(--shy-focus-ring-width);
      outline-style: solid;
      outline-color: var(--shy-color-focus);
      outline-offset: var(--shy-focus-ring-offset);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageViews {
  protected readonly i18n = inject(I18n);
  readonly workspaceSlug = input.required<string>();
  readonly pageId = input.required<string>();
  readonly active = input.required<PageViewKind>();
  protected readonly views = VIEWS;
}
