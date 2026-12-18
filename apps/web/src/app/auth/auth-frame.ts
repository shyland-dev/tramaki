import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IconComponent } from '@shyland-dev/ui';
import { BrandingService } from '../brand/branding';
import { Logo } from '../brand/logo';
import { ThemeSwitch } from '../brand/theme-switch';
import { I18n } from '../i18n/i18n';

// Moldura das telas de login e cadastro: marca à esquerda (padrão de ícones) e form à direita.
// Em retrato (celular e tablet em pé) vira uma coluna, com a marca compacta no topo.
@Component({
  selector: 'app-auth-frame',
  imports: [IconComponent, Logo, ThemeSwitch],
  template: `
    <aside class="hero tramaki-hero">
      <div class="hero-content">
        <app-logo class="logo" tone="light" [wordmark]="false" />
        <p class="name">{{ branding.name() }}</p>
        @let t = i18n.t().authFrame;
        <p class="tagline">{{ t.tagline }}</p>
        <ul class="features">
          <li><shy-icon name="people" /> {{ t.realtime }}</li>
          <li><shy-icon name="shield-check" /> {{ t.reviewed }}</li>
          <li><shy-icon name="robot" /> {{ t.agents }}</li>
        </ul>
      </div>
    </aside>
    <main class="panel">
      <app-theme-switch class="theme" />
      <div class="content">
        <ng-content />
      </div>
    </main>
  `,
  styleUrl: './auth-frame.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthFrame {
  protected readonly i18n = inject(I18n);
  protected readonly branding = inject(BrandingService);
}
