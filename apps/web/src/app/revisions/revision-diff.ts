import { ChangeDetectionStrategy, Component, computed, input, inject } from '@angular/core';
import type { DiffLine } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';

// Diff linha a linha do Markdown (ADR 0005). Cor e sinal (+/−) juntos: a cor nunca é a única pista.
@Component({
  selector: 'app-revision-diff',
  template: `
    <p class="summary shy-small">
      <span class="added">+{{ added() }} {{ i18n.t().production.lines(added()) }}</span>
      <span class="removed">−{{ removed() }} {{ i18n.t().production.lines(removed()) }}</span>
    </p>
    @if (changed()) {
      <!-- Rolável: tabindex para quem usa só teclado conseguir rolar o diff. -->
      <ol class="lines" tabindex="0" [attr.aria-label]="label() || i18n.t().production.diffLabel">
        @for (line of lines(); track $index) {
          <li [class]="line.type">
            <span class="sign" aria-hidden="true">{{ signs[line.type] }}</span>
            <span class="shy-sr-only">{{ names()[line.type] }}</span>
            <span class="text">{{ line.text || ' ' }}</span>
          </li>
        }
      </ol>
    } @else {
      <p class="shy-small muted">{{ i18n.t().production.noDiff }}</p>
    }
  `,
  styleUrl: './revision-diff.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RevisionDiffView {
  protected readonly i18n = inject(I18n);
  readonly lines = input.required<DiffLine[]>();
  /** Vazio: "Diferenças entre as versões" no idioma atual. */
  readonly label = input('');

  protected readonly signs = { same: ' ', added: '+', removed: '−' } as const;
  protected readonly names = computed(() => {
    const t = this.i18n.t().production;
    return { same: '', added: t.added, removed: t.removed };
  });
  protected readonly added = computed(() => this.count('added'));
  protected readonly removed = computed(() => this.count('removed'));
  protected readonly changed = computed(() => this.added() + this.removed() > 0);

  private count(type: DiffLine['type']): number {
    return this.lines().filter((line) => line.type === type).length;
  }
}
