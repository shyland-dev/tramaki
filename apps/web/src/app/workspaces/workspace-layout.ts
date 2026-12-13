import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AlertComponent, ButtonComponent, IconComponent, SkeletonComponent } from '@shyland-dev/ui';
import { ROLE_LABELS, type Role } from '@tramaki/shared';
import { CurrentWorkspace } from './current-workspace';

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
  ],
  providers: [CurrentWorkspace],
  template: `
    <section class="shy-container page">
      @if (current.error(); as message) {
        <shy-alert intent="warning" heading="Não foi possível abrir">
          {{ message }}
          <a slot="action" shyButton size="sm" variant="outline" intent="warning" routerLink="/"
            >Voltar ao início</a
          >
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
            <span class="role shy-small">Seu papel: {{ roleLabel(role) }}</span>
          }
        </header>
        <nav class="tabs" aria-label="Seções do workspace">
          <a
            [routerLink]="['/w', workspace.slug]"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: true }"
            title="Páginas"
            ><shy-icon name="journal-text" /> <span class="tramaki-wide-label">Páginas</span></a
          >
          <a [routerLink]="['/w', workspace.slug, 'map']" routerLinkActive="active" title="Mapa"
            ><shy-icon name="diagram-3" /> <span class="tramaki-wide-label">Mapa</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'activity']"
            routerLinkActive="active"
            title="Atividade"
            ><shy-icon name="clock-history" /> <span class="tramaki-wide-label">Atividade</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'publish']"
            routerLinkActive="active"
            title="Publicações"
            ><shy-icon name="send-check" /> <span class="tramaki-wide-label">Publicações</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'members']"
            routerLinkActive="active"
            title="Membros"
            ><shy-icon name="people" /> <span class="tramaki-wide-label">Membros</span></a
          >
        </nav>
        <router-outlet />
      } @else {
        <shy-skeleton variant="text" />
      }
    </section>
  `,
  styleUrl: './workspace-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceLayout {
  protected readonly current = inject(CurrentWorkspace);
  readonly slug = input.required<string>();

  constructor() {
    effect(() => void this.current.load(this.slug()));
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABELS[role];
  }
}
