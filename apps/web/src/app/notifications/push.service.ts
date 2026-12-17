import { Injectable, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type { PushKey, PushSubscriptionInput } from '@tramaki/shared';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { isIos } from '../pwa/pwa-install';

/**
 * - `insecure`: sem HTTPS o navegador não oferece push.
 * - `install`: no iPhone e no iPad, só com o app na Tela de Início.
 * - `denied`: a pessoa bloqueou as notificações no navegador.
 */
export type PushState = 'off' | 'on' | 'denied' | 'insecure' | 'install' | 'unsupported';

/** De quem são os avisos deste navegador: outra conta aqui precisa ligar os seus. */
const OWNER = 'tramaki.push';

/** Avisos neste aparelho com o app fechado (ADR 0037). */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly push = inject(SwPush, { optional: true });
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  readonly state = signal<PushState>('off');
  readonly busy = signal(false);

  /** Ao abrir o app: confere o estado e renova a inscrição (sessão, idioma ou chave novos). */
  async sync(): Promise<void> {
    this.state.set(this.support());
    if (this.state() !== 'off' || !this.mine()) return;
    const current = await firstValueFrom(this.push!.subscription);
    if (!current) return;
    this.state.set('on');
    try {
      const { publicKey } = await this.key();
      const same = encode(current.options.applicationServerKey) === publicKey;
      if (!same) await current.unsubscribe();
      await this.save(same ? current : await this.subscribe(publicKey));
    } catch {
      // Sem rede: tenta de novo na próxima vez que o app abrir.
    }
  }

  /** Pede a permissão ao navegador e liga. `false`: não deu (a tela explica). */
  async enable(): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      const { publicKey } = await this.key();
      const current = await firstValueFrom(this.push!.subscription);
      if (current && encode(current.options.applicationServerKey) !== publicKey)
        await current.unsubscribe();
      await this.save(await this.subscribe(publicKey));
      localStorage.setItem(OWNER, this.auth.user()!.id);
      this.state.set('on');
      return true;
    } catch {
      this.state.set(this.support());
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async disable(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    localStorage.removeItem(OWNER);
    this.state.set('off');
    try {
      const current = await firstValueFrom(this.push!.subscription);
      if (!current) return;
      // Cancelar no navegador já basta; avisar o server só limpa antes.
      await current.unsubscribe();
      await request('DELETE', { endpoint: current.endpoint });
    } catch {
      // O server descobre no próximo envio, quando o serviço de push responder que não existe.
    } finally {
      this.busy.set(false);
    }
  }

  private support(): PushState {
    if (!window.isSecureContext) return 'insecure';
    if (!this.push?.isEnabled || !('PushManager' in window))
      return isIos(navigator) && !('PushManager' in window) ? 'install' : 'unsupported';
    return Notification.permission === 'denied' ? 'denied' : 'off';
  }

  private mine(): boolean {
    const me = this.auth.user()?.id;
    return !!me && localStorage.getItem(OWNER) === me;
  }

  private subscribe(serverPublicKey: string): Promise<PushSubscription> {
    return this.push!.requestSubscription({ serverPublicKey });
  }

  private async key(): Promise<PushKey> {
    return (await (await request('GET')).json()) as PushKey;
  }

  private async save(subscription: PushSubscription): Promise<void> {
    const { endpoint, keys } = subscription.toJSON();
    await request('PUT', {
      endpoint,
      keys,
      locale: this.i18n.locale(),
    } as PushSubscriptionInput);
  }
}

async function request(method: string, body?: unknown): Promise<Response> {
  const response = await fetch('/api/me/push', {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(String(response.status));
  return response;
}

function encode(key: ArrayBuffer | null): string {
  return btoa(String.fromCharCode(...new Uint8Array(key ?? new ArrayBuffer(0))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
