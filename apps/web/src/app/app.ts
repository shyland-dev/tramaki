import { ChangeDetectionStrategy, Component, Injector, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ScrollbarComponent } from '@shyland-dev/ui';
import { BrandingService } from './brand/branding';

@Component({
  imports: [RouterOutlet, ScrollbarComponent],
  selector: 'app-root',
  // Barra de rolagem por cima do conteúdo, em todas as telas. Com @defer, a lib segue fora do bundle inicial
  // (ADR 0016); até ela chegar vale a barra do navegador.
  template: `
    <router-outlet />
    @defer (on idle) {
      <shy-scrollbar />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  constructor() {
    // Avisos da PWA (versão nova, sem conexão) usam a lib de UI: carregados à parte, fora do bundle inicial.
    const injector = inject(Injector);
    // Marca da instalação (ADR 0044): a guardada já vale; a do server chega logo depois.
    void inject(BrandingService).load();
    void import('./pwa/pwa-status').then(({ PwaStatus }) => injector.get(PwaStatus).start());
  }
}
