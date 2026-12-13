import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { DiffLine } from '@tramaki/shared';

// Diff linha a linha do Markdown (ADR 0005). Cor e sinal (+/−) juntos: a cor nunca é a única pista.
@Component({
  selector: 'app-revision-diff',
  template: `
    <p class="summary shy-small">
      <span class="added">+{{ added() }} {{ added() === 1 ? 'linha' : 'linhas' }}</span>
      <span class="removed">−{{ removed() }} {{ removed() === 1 ? 'linha' : 'linhas' }}</span>
    </p>
    @if (changed()) {
      <!-- Rolável: tabindex para quem usa só teclado conseguir rolar o diff. -->
      <ol class="lines" tabindex="0" [attr.aria-label]="label()">
        @for (line of lines(); track $index) {
          <li [class]="line.type">
            <span class="sign" aria-hidden="true">{{ signs[line.type] }}</span>
            <span class="shy-sr-only">{{ names[line.type] }}</span>
            <span class="text">{{ line.text || ' ' }}</span>
          </li>
        }
      </ol>
    } @else {
      <p class="shy-small muted">Nenhuma diferença no texto.</p>
    }
  `,
  styleUrl: './revision-diff.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RevisionDiffView {
  readonly lines = input.required<DiffLine[]>();
  readonly label = input('Diferenças entre as versões');

  protected readonly signs = { same: ' ', added: '+', removed: '−' } as const;
  protected readonly names = { same: '', added: 'Adicionado: ', removed: 'Removido: ' } as const;
  protected readonly added = computed(() => this.count('added'));
  protected readonly removed = computed(() => this.count('removed'));
  protected readonly changed = computed(() => this.added() + this.removed() > 0);

  private count(type: DiffLine['type']): number {
    return this.lines().filter((line) => line.type === type).length;
  }
}
