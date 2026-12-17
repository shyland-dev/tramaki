import type { Editor } from '@tiptap/core';
import {
  iconArrowsAngleContract,
  iconArrowsAngleExpand,
  iconCodeSlash,
  iconDiagram3,
} from '@shyland-dev/ui/icons';
import { currentMessages } from '../i18n/i18n';
import { type Diagram, DiagramUnavailableError, type DrawDiagram } from './mermaid';

/** Espera depois da última tecla para desenhar de novo. */
const TYPING_MS = 400;

export interface DiagramView {
  /** Chamar quando o texto, a linguagem ou o modo (edição, leitura) mudar. */
  refresh: (isMermaid: boolean, code: string) => void;
  destroy: () => void;
}

/**
 * O diagrama de um bloco de código `mermaid` (ADR 0043): na leitura ele aparece no lugar do código; na
 * edição, quem escreve alterna entre os dois. O documento não muda: o texto continua sendo o código.
 */
export function diagramView(
  dom: HTMLElement,
  header: HTMLElement,
  editor: Editor,
  drawDiagram: DrawDiagram,
): DiagramView {
  const t = () => currentMessages().diagram;
  const figure = document.createElement('div');
  figure.className = 'tramaki-diagram';
  figure.contentEditable = 'false';
  const message = document.createElement('p');
  message.className = 'tramaki-diagram-message';
  message.contentEditable = 'false';
  message.hidden = true;
  dom.append(message, figure);

  const toggle = button(() => {
    chosen = !showing();
    update();
  });
  const zoom = button(() => {
    figure.toggleAttribute('data-zoom');
    labels();
  });
  header.append(toggle, zoom);

  let active = false;
  let code = '';
  /** Escolha da pessoa; null = diagrama na leitura, código na edição. */
  let chosen: boolean | null = null;
  let failed = false;
  let drawn: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  const showing = () => active && (chosen ?? !editor.isEditable);

  function labels(): void {
    const diagram = showing() && !failed;
    setButton(
      toggle,
      diagram ? iconCodeSlash.svg : iconDiagram3.svg,
      diagram ? t().code : t().show,
    );
    toggle.hidden = !active;
    const zoomed = figure.hasAttribute('data-zoom');
    setButton(
      zoom,
      zoomed ? iconArrowsAngleContract.svg : iconArrowsAngleExpand.svg,
      zoomed ? t().fit : t().zoom,
    );
    const natural = Number(figure.dataset['width'] ?? 0);
    zoom.hidden = !diagram || (!zoomed && natural <= figure.clientWidth);
    // Ampliado, o diagrama rola para os lados: o teclado precisa alcançar a área.
    if (zoomed) figure.tabIndex = 0;
    else figure.removeAttribute('tabindex');
  }

  function update(): void {
    const show = showing();
    dom.classList.toggle('is-diagram', show && !failed);
    message.hidden = !show || !failed;
    if (show && drawn !== code) {
      clearTimeout(timer);
      if (drawn === null) void draw();
      else timer = setTimeout(() => void draw(), TYPING_MS);
    }
    labels();
  }

  async function draw(): Promise<void> {
    const source = code;
    drawn = source;
    if (!source.trim()) {
      fail(t().empty);
      return;
    }
    if (!figure.childElementCount) figure.textContent = t().drawing;
    try {
      const { light, dark } = await drawDiagram(source);
      if (destroyed || source !== code) return;
      failed = false;
      figure.dataset['width'] = String(light.width);
      figure.replaceChildren(image(light, 'light'), image(dark, 'dark'));
    } catch (error) {
      if (destroyed || source !== code) return;
      if (error instanceof DiagramUnavailableError) {
        drawn = null;
        fail(t().unavailable);
      } else fail(t().invalid(reason(error)));
      return;
    }
    update();
  }

  /** Sem desenho, o código aparece com o motivo em cima. */
  function fail(text: string): void {
    failed = true;
    message.textContent = text;
    figure.replaceChildren();
    const show = showing();
    dom.classList.remove('is-diagram');
    message.hidden = !show;
    labels();
  }

  const image = ({ src, width, height, title }: Diagram, theme: string) => {
    const element = document.createElement('img');
    element.src = src;
    element.width = width;
    element.height = height;
    element.alt = title || t().alt;
    element.dataset['diagramTheme'] = theme;
    return element;
  };

  /** Só nos blocos que são diagrama. */
  let resize: ResizeObserver | null = null;

  return {
    refresh: (isMermaid, text) => {
      if (code !== text) failed = false;
      active = isMermaid;
      code = text;
      if (active && !resize) {
        resize = new ResizeObserver(() => labels());
        resize.observe(figure);
      }
      update();
    },
    destroy: () => {
      destroyed = true;
      clearTimeout(timer);
      resize?.disconnect();
    },
  };
}

function button(action: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.hidden = true;
  element.addEventListener('click', action);
  return element;
}

/** Ícone com o nome ao lado; no celular o CSS esconde o nome, que continua no leitor de tela. */
function setButton(element: HTMLButtonElement, svg: string, label: string): void {
  if (element.dataset['label'] === label) return;
  element.dataset['label'] = label;
  element.title = label;
  const text = document.createElement('span');
  text.textContent = label;
  element.innerHTML = svg; // constante da lib de ícones
  element.firstElementChild?.setAttribute('aria-hidden', 'true');
  element.append(text);
}

/** Primeira linha do erro do Mermaid, que diz onde o texto está errado. */
const reason = (error: unknown) =>
  String((error as { message?: unknown } | null)?.message ?? error)
    .split('\n')[0]!
    .replace(/:\s*$/, '')
    .slice(0, 200);
