/**
 * Captura do pedido de instalação da PWA, separada do PwaInstall: o main.ts a chama antes do Angular
 * subir e este arquivo não importa a lib de UI, que fica fora do bundle inicial.
 */

/** Evento do Chrome, Edge e Android: guarda o pedido de instalação para mostrar na hora certa. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let captured: InstallPromptEvent | null = null;
let onCaptured: ((event: InstallPromptEvent) => void) | null = null;

/**
 * Chamado no main.ts, antes do Angular subir: o `beforeinstallprompt` pode chegar cedo.
 * O `preventDefault` troca a mini barra do Chrome no celular pelo nosso aviso.
 */
export function listenForInstallPrompt(target: Window = window): void {
  target.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    captured = event as InstallPromptEvent;
    onCaptured?.(captured);
  });
}

/** O pedido guardado até agora (ou null). */
export function capturedPrompt(): InstallPromptEvent | null {
  return captured;
}

/** Avisa quando chegar um pedido novo. */
export function onPromptCaptured(callback: (event: InstallPromptEvent) => void): void {
  onCaptured = callback;
}

/** O pedido só vale uma vez: depois de usado ou com o app instalado, some. */
export function clearCapturedPrompt(): void {
  captured = null;
}
