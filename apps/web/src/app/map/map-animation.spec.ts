import { storeAnimation, storedAnimation } from './map-animation';

describe('animação do grafo', () => {
  beforeEach(() => localStorage.clear());

  it('começa desligada', () => {
    expect(storedAnimation('ana')).toBe(false);
  });

  it('guarda a escolha de cada pessoa no mesmo navegador', () => {
    storeAnimation('ana', true);
    expect(storedAnimation('ana')).toBe(true);
    expect(storedAnimation('bia')).toBe(false);
    storeAnimation('ana', false);
    expect(storedAnimation('ana')).toBe(false);
  });
});
