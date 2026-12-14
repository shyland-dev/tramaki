import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  IconComponent,
  SkeletonComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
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
    TooltipDirective,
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
            shyTooltip="Rascunhos: spaces e páginas em edição"
            ><shy-icon name="journal-text" /> <span class="tab-label">Páginas</span></a
          >
          <!-- Produção (#134): aba própria e destacada, só com as páginas oficiais. -->
          <a
            class="tab-production"
            [routerLink]="['/w', workspace.slug, 'production']"
            routerLinkActive="active"
            shyTooltip="Só as páginas revisadas e aprovadas"
            ><shy-icon name="patch-check-fill" /> <span class="tab-label">Publicado</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'search']"
            routerLinkActive="active"
            shyTooltip="Buscar por título e conteúdo nos rascunhos ou no que está publicado"
            ><shy-icon name="search" /> <span class="tab-label">Busca</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'map']"
            routerLinkActive="active"
            shyTooltip="Índice de todas as páginas, para pessoas e agentes de IA"
            ><shy-icon name="diagram-3" /> <span class="tab-label">Mapa</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'activity']"
            routerLinkActive="active"
            shyTooltip="Quem mudou o quê e quando"
            ><shy-icon name="clock-history" /> <span class="tab-label">Atividade</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'publish']"
            routerLinkActive="active"
            shyTooltip="Pedidos para publicar páginas"
            ><shy-icon name="send-check" /> <span class="tab-label">Aprovações</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'integrations']"
            routerLinkActive="active"
            shyTooltip="GitHub e agentes de IA (Claude Code, ChatGPT, Cursor...)"
            ><shy-icon name="plug" /> <span class="tab-label">Integrações</span></a
          >
          <a
            [routerLink]="['/w', workspace.slug, 'members']"
            routerLinkActive="active"
            shyTooltip="Pessoas, papéis e convites"
            ><shy-icon name="people" /> <span class="tab-label">Membros</span></a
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
    // Atualização ao vivo das telas (SSE, #162): uma conexão por workspace aberto.
    effect((onCleanup) => {
      const id = this.current.detail()?.id;
      if (id) onCleanup(this.current.listen(id));
    });
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABELS[role];
  }
}
