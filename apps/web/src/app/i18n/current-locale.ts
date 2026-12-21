import { Injectable, signal } from '@angular/core';
import { storedLocale, type Locale } from './locale';

/** Idioma atual, sem os textos: para quem carrega na abertura do app. Quem troca é o `I18n.set`. */
@Injectable({ providedIn: 'root' })
export class CurrentLocale {
  readonly locale = signal<Locale>(storedLocale());
}
