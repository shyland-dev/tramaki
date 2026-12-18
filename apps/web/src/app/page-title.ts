import { effect, inject } from '@angular/core';
import { BrandingService } from './brand/branding';

/**
 * Título da aba do navegador com o nome do que está aberto (#244, WCAG 2.4.2): "Nome · Seção · Tramaki".
 * O da rota é só a seção e vale até os dados chegarem. Chamar no construtor da tela.
 */
export function usePageTitle(name: () => string | undefined, section: () => string): void {
  const branding = inject(BrandingService);
  effect(() => {
    const current = name();
    // O nome da página fica como está; só o do produto vira o da marca.
    if (current) branding.setTitle(`${section()} · Tramaki`, current);
  });
}
