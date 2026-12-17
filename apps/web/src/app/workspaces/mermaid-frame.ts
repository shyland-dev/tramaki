import type { Diagram } from './mermaid';

type Theme = 'default' | 'dark';
type Render = (code: string, theme: Theme) => Promise<Diagram>;
interface FrameWindow extends Window {
  drawMermaid?: (code: string, theme: Theme) => Promise<Omit<Diagram, 'src'> & { svg: string }>;
}

const LOAD_MS = 20_000;

/**
 * O Mermaid roda num iframe escondido, com uma CSP que só deixa carregar o próprio Mermaid deste domínio.
 * O texto do diagrama é de quem escreveu a página e pode pedir imagem, fonte ou CSS de fora: aqui nada
 * disso sai (ADR 0033), e o estilo dele não encosta no app.
 */
function frameHtml(nonce: string): string {
  const origin = location.origin;
  return `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' ${origin}/vendor/; style-src 'unsafe-inline'">
<body>
<script type="module" nonce="${nonce}">
import mermaid from '${origin}/vendor/mermaid/mermaid.esm.min.mjs';
window.drawMermaid = async (code, theme) => {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme,
    fontFamily: 'system-ui, sans-serif',
    // Texto em SVG puro: HTML dentro de SVG não aparece em imagem no Safari.
    htmlLabels: false,
    flowchart: { htmlLabels: false },
  });
  const box = document.createElement('div');
  document.body.append(box);
  try {
    const { svg } = await mermaid.render('diagram', code, box);
    box.innerHTML = svg;
    const element = box.querySelector('svg');
    const { width, height } = element.viewBox.baseVal;
    element.setAttribute('width', String(width));
    element.setAttribute('height', String(height));
    element.style.maxWidth = '';
    return {
      svg: new XMLSerializer().serializeToString(element),
      width: Math.ceil(width),
      height: Math.ceil(height),
      title: element.querySelector(':scope > title')?.textContent ?? '',
    };
  } finally {
    box.remove();
  }
};
</script>`;
}

let loading: Promise<Render> | null = null;

/** Carrega o Mermaid no primeiro diagrama da visita. Um desenho por vez: a configuração é global nele. */
export function loadMermaid(): Promise<Render> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<Render> {
  const frame = document.createElement('iframe');
  frame.className = 'tramaki-diagram-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.srcdoc = frameHtml(crypto.randomUUID());
  await new Promise<void>((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error('tempo esgotado')), LOAD_MS);
    frame.addEventListener('load', () => {
      clearTimeout(limit);
      resolve();
    });
    document.body.append(frame);
  }).catch((error: unknown) => {
    frame.remove();
    throw error;
  });
  const draw = (frame.contentWindow as FrameWindow | null)?.drawMermaid;
  if (!draw) {
    frame.remove();
    throw new Error('o Mermaid não carregou');
  }
  let queue: Promise<unknown> = Promise.resolve();
  return (code, theme) => {
    const result = queue.then(async () => {
      const { svg, ...diagram } = await draw(code, theme);
      return { ...diagram, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
    });
    queue = result.catch(() => undefined);
    return result;
  };
}
