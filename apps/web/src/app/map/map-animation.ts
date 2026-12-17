const STORAGE_KEY = 'tramaki.map-animation';

/**
 * Animar o grafo do Mapa: desligado por padrão. A escolha é de cada pessoa (várias podem usar o mesmo
 * navegador) e fica no aparelho: ligar no computador não faz o celular travar.
 */
export function storedAnimation(userId: string | undefined): boolean {
  try {
    return localStorage.getItem(keyOf(userId)) === 'on';
  } catch {
    return false;
  }
}

export function storeAnimation(userId: string | undefined, animated: boolean): void {
  try {
    if (animated) localStorage.setItem(keyOf(userId), 'on');
    else localStorage.removeItem(keyOf(userId));
  } catch {
    // Sem localStorage (modo privado restrito): vale só nesta tela.
  }
}

function keyOf(userId: string | undefined): string {
  return userId ? `${STORAGE_KEY}.${userId}` : STORAGE_KEY;
}
