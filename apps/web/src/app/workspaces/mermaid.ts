import { loadMermaid } from './mermaid-frame';

/** Diagrama desenhado: um SVG que entra na página como imagem (ADR 0043). */
export interface Diagram {
  src: string;
  width: number;
  height: number;
  /** `accTitle` do diagrama, se quem escreveu pôs um. */
  title: string;
}

export interface DiagramPair {
  light: Diagram;
  dark: Diagram;
}

export type DrawDiagram = (code: string) => Promise<DiagramPair>;

/** O Mermaid não carregou (sem rede). Diferente de um erro no texto do diagrama. */
export class DiagramUnavailableError extends Error {}

/** Últimos desenhos: trocar de aba ou receber uma versão nova não desenha tudo de novo. */
const cache = new Map<string, Promise<DiagramPair>>();
const CACHE_LIMIT = 50;

/** Desenha nos dois temas: o CSS mostra o certo, e o PDF sai claro sem esperar outro desenho. */
export const drawDiagram: DrawDiagram = (code) => {
  const known = cache.get(code);
  if (known) return known;
  const drawing = draw(code);
  cache.set(code, drawing);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  // Erro não fica guardado: sem rede agora pode funcionar daqui a pouco.
  drawing.catch(() => cache.delete(code));
  return drawing;
};

async function draw(code: string): Promise<DiagramPair> {
  const render = await loadMermaid().catch((error: unknown) => {
    throw new DiagramUnavailableError(String(error));
  });
  return { light: await render(code, 'default'), dark: await render(code, 'dark') };
}
