/**
 * Navegação de página inteira (fluxo OAuth: consentimento e volta para o app do agente).
 * Fica num objeto para os testes trocarem, já que o jsdom não navega.
 */
export const pageNavigation = {
  assign(url: string): void {
    location.assign(url);
  },
};
