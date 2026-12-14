import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IconComponent } from '@shyland-dev/ui';
import { Logo } from '../brand/logo';
import { ThemeSwitch } from '../brand/theme-switch';

// Moldura das telas de login e cadastro: marca à esquerda (padrão de ícones) e form à direita.
// Em retrato (celular e tablet em pé) vira uma coluna, com a marca compacta no topo.
@Component({
  selector: 'app-auth-frame',
  imports: [IconComponent, Logo, ThemeSwitch],
  template: `
    <aside class="hero tramaki-hero">
      <div class="hero-content">
        <app-logo class="logo" tone="light" [wordmark]="false" />
        <p class="name">Tramaki</p>
        <p class="tagline">Rascunhe junto. Publique com revisão.</p>
        <ul class="features">
          <li><shy-icon name="people" /> Edição colaborativa em tempo real</li>
          <li><shy-icon name="shield-check" /> Só é publicado o que alguém aprova</li>
          <li><shy-icon name="robot" /> Agentes de IA escrevem no rascunho</li>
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
export class AuthFrame {}
