import { Injectable, computed, inject, signal } from '@angular/core';
import { SnackbarService } from '@shyland-dev/ui';

/** Evento do Chrome, Edge e Android: guarda o pedido de instalação para mostrar na hora certa. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Quem dispensou o aviso só o vê de novo depois disso. */
export const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
const SNOOZE_KEY = 'tramaki.pwa-install.dismissed-at';
/** Espera um pouco depois do login: o aviso não disputa atenção com a tela que acabou de abrir. */
const SUGGEST_DELAY_MS = 4000;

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

/** iPhone e iPad (o iPadOS se apresenta como Mac, mas tem toque). */
export function isIos(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  );
}

/** Já aberto como app instalado. */
export function isStandalone(win: Window = window): boolean {
  return (
    win.matchMedia?.('(display-mode: standalone)').matches === true ||
    (win.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Sugere instalar o Tramaki como app (PWA).
 * - Chrome, Edge e Android: o botão "Instalar" abre o diálogo nativo do navegador.
 * - iPhone e iPad: o Safari não tem API de instalação; o aviso mostra o passo a passo.
 * Não aparece com o app já instalado e respeita quem dispensou (SNOOZE_MS).
 */
@Injectable({ providedIn: 'root' })
export class PwaInstall {
  private readonly snackbar = inject(SnackbarService);
  private readonly prompt = signal<InstallPromptEvent | null>(captured);
  private readonly ios = isIos(navigator) && !isStandalone();
  private suggested = false;

  /** `prompt`: diálogo nativo; `ios`: instruções; `null`: nada a oferecer. */
  readonly mode = computed<'prompt' | 'ios' | null>(() =>
    this.prompt() ? 'prompt' : this.ios ? 'ios' : null,
  );

  constructor() {
    onCaptured = (event) => this.prompt.set(event);
    window.addEventListener('appinstalled', () => {
      this.prompt.set(null);
      captured = null;
      this.snackbar.show('Tramaki instalado. Abra pelo ícone na tela inicial.', {
        id: 'pwa-install',
        intent: 'success',
      });
    });
  }

  /** Chamado pelo shell (telas logadas). Mostra o aviso uma vez por carregamento, se fizer sentido. */
  suggest(): void {
    if (this.suggested || this.snoozed()) return;
    this.suggested = true;
    setTimeout(() => void this.showSuggestion(), SUGGEST_DELAY_MS);
  }

  /** Botão "Instalar app" do menu: abre o diálogo nativo ou mostra o passo a passo do iPhone. */
  async install(): Promise<void> {
    const event = this.prompt();
    if (event) {
      await event.prompt();
      const { outcome } = await event.userChoice;
      // O evento só vale uma vez; o navegador manda outro se a pessoa recusar e puder tentar de novo.
      this.prompt.set(null);
      captured = null;
      if (outcome === 'dismissed') this.snooze();
    } else if (this.ios) {
      await this.showIosSteps();
    }
  }

  private async showSuggestion(): Promise<void> {
    const mode = this.mode();
    if (!mode) return;
    if (mode === 'ios') {
      await this.showIosSteps();
      return;
    }
    const ref = this.snackbar.show(
      'Instale o Tramaki: abre em tela cheia, mais rápido e fica junto dos seus apps.',
      { id: 'pwa-install', action: { label: 'Instalar' }, duration: 0 },
    );
    const reason = await ref.closed;
    if (reason === 'action') await this.install();
    else if (reason === 'dismiss') this.snooze();
  }

  private async showIosSteps(): Promise<void> {
    const ref = this.snackbar.show(
      'Para instalar o Tramaki no iPhone ou iPad: toque em Compartilhar e depois em "Adicionar à Tela de Início".',
      { id: 'pwa-install', action: { label: 'Entendi' }, duration: 0 },
    );
    if ((await ref.closed) !== 'timeout') this.snooze();
  }

  private snoozed(): boolean {
    const at = Number(localStorage.getItem(SNOOZE_KEY) ?? 0);
    return Date.now() - at < SNOOZE_MS;
  }

  private snooze(): void {
    localStorage.setItem(SNOOZE_KEY, String(Date.now()));
  }
}
