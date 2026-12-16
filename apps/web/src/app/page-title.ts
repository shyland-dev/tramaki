import { effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';

/**
 * Título da aba do navegador com o nome do que está aberto (#244, WCAG 2.4.2): "Nome · Seção · Tramaki".
 * O da rota é só a seção e vale até os dados chegarem. Chamar no construtor da tela.
 */
export function usePageTitle(name: () => string | undefined, section: () => string): void {
  const title = inject(Title);
  effect(() => {
    const current = name();
    if (current) title.setTitle(`${current} · ${section()} · Tramaki`);
  });
}
