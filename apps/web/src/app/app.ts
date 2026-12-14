import { ChangeDetectionStrategy, Component, Injector, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  template: '<router-outlet />',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  constructor() {
    // Avisos da PWA (versão nova, sem conexão) usam a lib de UI: carregados à parte, fora do bundle inicial.
    const injector = inject(Injector);
    void import('./pwa/pwa-status').then(({ PwaStatus }) => injector.get(PwaStatus).start());
  }
}
