import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { EmptyStateComponent } from '@shyland-dev/ui';
import { AuthService } from '../auth/auth.service';

// Início provisório: workspaces e páginas chegam nas próximas issues da Fase 1.
@Component({
  selector: 'app-home',
  imports: [EmptyStateComponent],
  template: `
    <section class="shy-container">
      <h1 class="shy-h2">Olá, {{ auth.user()?.name }}</h1>
      <shy-empty-state icon="journal-text" heading="Nenhum workspace ainda">
        Em breve você vai criar workspaces, spaces e páginas aqui.
      </shy-empty-state>
    </section>
  `,
  styles: `
    section {
      padding-block-start: var(--shy-space-8);
      padding-block-end: var(--shy-space-8);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  protected readonly auth = inject(AuthService);
}
