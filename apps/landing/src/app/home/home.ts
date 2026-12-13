import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  type TemplateRef,
} from '@angular/core';
import {
  AccordionComponent,
  AccordionItemComponent,
  BadgeComponent,
  ButtonComponent,
  CardComponent,
  DrawerComponent,
  DrawerService,
  IconButtonComponent,
  IconComponent,
  type ShyOverlayContext,
  type ShyOverlayRef,
} from '@shyland-dev/ui';
import type { LandingContent } from '../content/content';
import { PAGES } from '../content/pages';
import { Seo } from '../seo';
import { ThemeSwitch } from '../theme-switch';

@Component({
  selector: 'app-home',
  imports: [
    AccordionComponent,
    AccordionItemComponent,
    BadgeComponent,
    ButtonComponent,
    CardComponent,
    DrawerComponent,
    IconButtonComponent,
    IconComponent,
    ThemeSwitch,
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
  private readonly drawer = inject(DrawerService);

  /** Itens do painel lateral (os mesmos da navegação do header). */
  protected readonly menuItems = computed(() => {
    const nav = this.content().nav;
    return [
      { id: 'how-it-works', label: nav.how },
      { id: 'features', label: nav.features },
      { id: 'plans', label: nav.plans },
      { id: 'faq', label: nav.faq },
    ];
  });

  protected openMenu(menu: TemplateRef<ShyOverlayContext<unknown>>): void {
    this.drawer.open(menu, { side: 'end', dragToClose: true });
  }

  // Fecha o painel e só depois rola até a seção (o painel trava o scroll enquanto aberto).
  protected async goTo(event: Event, id: string, ref: ShyOverlayRef): Promise<void> {
    event.preventDefault();
    await ref.close();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `#${id}`);
  }

  constructor() {
    const seo = inject(Seo);
    effect(() => seo.apply(this.content()));
  }
}
