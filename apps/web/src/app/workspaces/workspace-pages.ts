import { ChangeDetectionStrategy, Component } from '@angular/core';
import { EmptyStateComponent } from '@shyland-dev/ui';

// Aba "Páginas": spaces e páginas chegam na #21.
@Component({
  selector: 'app-workspace-pages',
  imports: [EmptyStateComponent],
  template: `
    <shy-empty-state icon="journal-text" heading="Nenhuma página ainda">
      Spaces e páginas chegam em breve.
    </shy-empty-state>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspacePages {}
