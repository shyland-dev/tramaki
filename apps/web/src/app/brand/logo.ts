import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { BrandingService } from './branding';

/**
 * Logo do Tramaki: a marca (um "T" de três fios entrelaçados) e, opcionalmente, o nome.
 * `tone="light"` é para fundos de marca (jade); `default` serve nos temas claro e escuro.
 *
 * Com marca própria (ADR 0044): o logo enviado pelo admin, com a versão do tema claro quando há; sem
 * logo, só o nome da marca.
 */
@Component({
  selector: 'app-logo',
  template: `
    @if (custom(); as logo) {
      <img class="custom" [src]="logo.dark" [attr.alt]="branding.name()" data-logo-theme="dark" />
      @if (logo.light) {
        <img
          class="custom"
          [src]="logo.light"
          [attr.alt]="branding.name()"
          data-logo-theme="light"
        />
      }
    } @else if (renamed()) {
      <span class="word">{{ branding.name() }}</span>
    } @else {
      <img
        class="mark"
        [src]="src()"
        [attr.alt]="wordmark() ? '' : 'Tramaki'"
        width="64"
        height="64"
      />
      @if (wordmark()) {
        <span class="word"><span class="tra">tra</span>maki</span>
      }
    }
  `,
  styleUrl: './logo.css',
  host: { '[class]': '"size-" + size() + " tone-" + tone()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Logo {
  readonly size = input<'sm' | 'md' | 'lg' | 'xl'>('md');
  readonly tone = input<'default' | 'light'>('default');
  readonly wordmark = input(true);

  protected readonly branding = inject(BrandingService);
  /** Logo enviado; no fundo de marca vale sempre o do tema escuro, que é feito para fundo forte. */
  protected readonly custom = computed(() => {
    const dark = this.branding.image('logo');
    const light = this.branding.image('logoLight');
    if (!dark && !light) return null;
    if (this.tone() === 'light') return { dark: dark ?? light!, light: null };
    return { dark: dark ?? light!, light: dark && light ? light : null };
  });
  protected readonly renamed = computed(() => this.branding.current().name !== '');

  protected readonly src = computed(() =>
    this.tone() === 'light' ? 'brand/mark-light.svg' : 'brand/mark.svg',
  );
}
