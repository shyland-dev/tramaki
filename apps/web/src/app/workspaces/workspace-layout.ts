import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  type IsActiveMatchOptions,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  IconComponent,
  SkeletonComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import { filter, map } from 'rxjs';
import { ROLE_LABELS_BY_LOCALE, type Role } from '@tramaki/shared';
import { CurrentWorkspace } from './current-workspace';
import { AuthService } from '../auth/auth.service';
import { OfflineSync } from '../offline/offline-sync';
import { I18n } from '../i18n/i18n';

/** Seções que leem o Staging. */
const DRAFT_SECTIONS = new Set([
  '',
  'p/:pageId',
  'p/:pageId/history',
  'map',
  'activity',
  'publish',
  'publish/:promotionId',
]);

// /w/:slug: carrega o workspace e mostra a navegação entre as seções.
@Component({
  selector: 'app-workspace-layout',
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    AlertComponent,
    ButtonComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  providers: [CurrentWorkspace],
  template: `
    @let t = i18n.t().workspace;
    @let tab = t.tabs;
    <section
      class="shy-container page"
      [class.in-page]="inPage() || current.fullHeight()"
      [class.tramaki-full-height]="current.fullHeight()"
    >
      @if (current.error(); as message) {
        <shy-alert intent="warning" [heading]="t.openFailed">
          {{ message }}
          <a slot="action" shyButton size="sm" variant="outline" intent="warning" routerLink="/">{{
            i18n.t().common.backHome
          }}</a>
        </shy-alert>
      } @else if (current.detail(); as workspace) {
        <header class="banner tramaki-hero">
          <span class="monogram" aria-hidden="true">{{
            workspace.name.charAt(0).toUpperCase()
          }}</span>
          <div class="title">
            <h1 class="shy-h2">{{ workspace.name }}</h1>
            <span class="slug shy-small">/w/{{ workspace.slug }}</span>
          </div>
          @if (current.role(); as role) {
            <!-- No celular só o papel fica visível; o prefixo segue para o leitor de tela (#203). -->
            <span class="role shy-small"
              ><span class="role-prefix">{{ t.rolePrefix }} </span>{{ roleLabel(role) }}</span
            >
          }
        </header>
        @if (auth.offline()) {
          <shy-alert class="offline" intent="info" [heading]="t.offlineHeading">
            {{ t.offlineText }}
            <a
              slot="action"
              class="offline-action"
              shyButton
              size="sm"
              variant="outline"
              intent="info"
              [routerLink]="['/w', workspace.slug, 'production']"
              >{{ t.openPublished }}</a
            >
          </shy-alert>
        }
        <nav class="tabs" [attr.aria-label]="t.sections">
          @if (!current.publishedOnly()) {
            <a
              [routerLink]="['/w', workspace.slug]"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="pagesTabMatch"
              [shyTooltip]="tab.pagesHint"
              ><shy-icon name="journal-text" /> <span class="tab-label">{{ tab.pages }}</span></a
            >
          }
          <!-- Produção (#134): aba própria e destacada, só com as páginas oficiais. -->
          <a
            class="tab-production"
            [routerLink]="['/w', workspace.slug, 'production']"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [shyTooltip]="tab.publishedHint"
            ><shy-icon name="patch-check-fill" />
            <span class="tab-label">{{ tab.published }}</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'search']"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [shyTooltip]="tab.searchHint"
            ><shy-icon name="search" /> <span class="tab-label">{{ tab.search }}</span></a
          >
          @if (!current.publishedOnly()) {
            <a
              [routerLink]="['/w', workspace.slug, 'map']"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [shyTooltip]="tab.mapHint"
              ><shy-icon name="diagram-3" /> <span class="tab-label">{{ tab.map }}</span></a
            >
          }
          @if (!current.publishedOnly()) {
            <a
              [routerLink]="['/w', workspace.slug, 'activity']"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [shyTooltip]="tab.activityHint"
              ><shy-icon name="clock-history" />
              <span class="tab-label">{{ tab.activity }}</span></a
            >
          }
          @if (!current.publishedOnly()) {
            <a
              [routerLink]="['/w', workspace.slug, 'publish']"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [shyTooltip]="tab.approvalsHint"
              ><shy-icon name="send-check" /> <span class="tab-label">{{ tab.approvals }}</span></a
            >
          }
          <a
            [routerLink]="['/w', workspace.slug, 'integrations']"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [shyTooltip]="tab.integrationsHint"
            ><shy-icon name="plug" /> <span class="tab-label">{{ tab.integrations }}</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'members']"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [shyTooltip]="tab.membersHint"
            ><shy-icon name="people" /> <span class="tab-label">{{ tab.members }}</span></a
          >
        </nav>
        @if (!draftRoute()) {
          <router-outlet />
        }
      } @else {
        <shy-skeleton variant="text" />
      }
    </section>
  `,
  styleUrl: './workspace-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceLayout {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly auth = inject(AuthService);
  private readonly offlineSync = inject(OfflineSync);
  readonly slug = input.required<string>();
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** Caminho da seção aberta, como está nas rotas (ex.: `p/:pageId/prod`). */
  private readonly section = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.sectionPath()),
    ),
    { initialValue: this.sectionPath() },
  );
  /** Dentro de uma página (rascunho, publicado ou histórico): no celular o banner sai da tela (#249). */
  protected readonly inPage = computed(() => this.section().startsWith('p/'));
  /** Seção de rascunho aberta por quem só vê o publicado (ADR 0031): não aparece, vai para o Publicado. */
  protected readonly draftRoute = computed(
    () => this.current.publishedOnly() && DRAFT_SECTIONS.has(this.section()),
  );
  /** A aba Páginas é a raiz do workspace: caminho exato, mas com qualquer ?space= (#243). */
  protected readonly pagesTabMatch: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };

  constructor() {
    effect(() => void this.current.load(this.slug()));
    // Link de rascunho (ou a raiz do workspace) para quem só vê o publicado: a versão oficial dela.
    effect(() => {
      if (!this.draftRoute()) return;
      const pageId = this.route.snapshot.firstChild?.paramMap.get('pageId');
      const target = pageId ? ['p', pageId, 'prod'] : ['production'];
      untracked(
        () => void this.router.navigate(['/w', this.slug(), ...target], { replaceUrl: true }),
      );
    });
    // Atualização ao vivo das telas (#162): uma conexão por workspace aberto.
    effect((onCleanup) => {
      const id = this.current.id();
      if (id) onCleanup(this.current.listen(id));
    });
    // Publicado salvo no aparelho (ADR 0021): ao abrir o workspace e a cada nova publicação.
    effect(() => {
      const id = this.current.detail()?.id;
      this.current.changes.promotions();
      if (id && !this.auth.offline()) void this.offlineSync.sync(id);
    });
  }

  private sectionPath(): string {
    return this.route.snapshot.firstChild?.routeConfig?.path ?? '';
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role];
  }
}
