import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import {
  AccordionComponent,
  AccordionItemComponent,
  BadgeComponent,
  ButtonComponent,
  CardComponent,
  IconComponent,
  ThemeToggleComponent,
} from '@shyland-dev/ui';
import type { LandingContent } from '../content/content';
import { PAGES } from '../content/pages';
import { Seo } from '../seo';

@Component({
  selector: 'app-home',
  imports: [
    AccordionComponent,
    AccordionItemComponent,
    BadgeComponent,
    ButtonComponent,
    CardComponent,
    IconComponent,
    ThemeToggleComponent,
  ],
  templateUrl: './home.html',
  styleUrl: './home.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  /** Conteúdo do idioma da rota (vem de `data.content` em app.routes.ts). */
  readonly content = input.required<LandingContent>();

  /** A outra versão de idioma, para o link de troca. */
  protected readonly other = computed(
    () => PAGES.find((p) => p.lang !== this.content().lang) ?? PAGES[0]!,
  );
  protected readonly year = new Date().getFullYear();

  constructor() {
    const seo = inject(Seo);
    effect(() => seo.apply(this.content()));
  }
}
