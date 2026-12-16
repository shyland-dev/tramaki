import { EventEmitter } from 'node:events';
import type { LivePoll } from '@tramaki/shared';
import type { Request, Response } from 'express';

/** Intervalo do sinal de vida do SSE: abaixo dos 60 s de timeout padrão do nginx. */
const PING_MS = 25_000;
/** Quanto uma consulta espera por novidade: abaixo do limite dos proxies (a Cloudflare corta em 100 s). */
export const POLL_WAIT_MS = 25_000;

/**
 * Avisos ao vivo em memória do processo (ADR 0018), por chave (workspace ou pessoa), em dois
 * transportes: SSE e consulta longa (long polling), para proxies que seguram o SSE, como o quick
 * tunnel da Cloudflare. A sequência de cada aviso fica guardada, então a consulta seguinte recebe o
 * que aconteceu entre as duas.
 */
export class LiveChannel<T extends string> {
  private readonly bus = new EventEmitter();
  /** Última sequência de cada aviso, por chave: no máximo uma entrada por categoria. */
  private readonly last = new Map<string, Map<T, number>>();
  /** Parte do relógio para uma sequência nova ser sempre maior que a de antes de um restart. */
  private readonly start = Date.now();
  private seq = this.start;

  constructor(private readonly event: string) {
    // Uma conexão aberta é um listener; muitas abas não são vazamento.
    this.bus.setMaxListeners(0);
  }

  publish(key: string, change: T): void {
    const changes = this.last.get(key) ?? new Map<T, number>();
    changes.set(change, ++this.seq);
    this.last.set(key, changes);
    this.bus.emit(key, change);
  }

  /** Escuta os avisos de uma chave. Devolve a função que para de escutar. */
  on(key: string, listener: (change: T) => void): () => void {
    this.bus.on(key, listener);
    return () => this.bus.off(key, listener);
  }

  /** SSE: `ready` assim que abre (o web confere que o proxy não segura a resposta) e depois os avisos. */
  stream(key: string, res: Response): void {
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // nginx (imagem web) não segura a resposta em buffer.
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const send = (event: string, data: string) => res.write(`event: ${event}\ndata: ${data}\n\n`);
    const off = this.on(key, (change) => send(this.event, change));
    res.write('retry: 5000\n\n');
    send('ready', '1');
    const ping = setInterval(() => send('ping', '1'), PING_MS);
    res.on('close', () => {
      clearInterval(ping);
      off();
    });
  }

  /** Consulta longa: responde na hora se algo mudou depois de `since`; senão espera o próximo aviso. */
  async poll(key: string, since: number | null, req: Request): Promise<LivePoll<T>> {
    if (since === null) return { seq: this.seq, changes: [], resync: false };
    // O server reiniciou: os avisos de antes se perderam, o web recarrega tudo.
    if (since < this.start) return { seq: this.seq, changes: [], resync: true };
    if (!this.since(key, since).length)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          off();
          req.socket.off('close', done);
          resolve();
        };
        const timer = setTimeout(done, POLL_WAIT_MS);
        const off = this.on(key, done);
        // A conexão, não a requisição: o `close` dela pode vir logo depois da leitura.
        req.socket.on('close', done);
      });
    return { seq: this.seq, changes: this.since(key, since), resync: false };
  }

  private since(key: string, since: number): T[] {
    return [...(this.last.get(key) ?? [])].filter(([, seq]) => seq > since).map(([name]) => name);
  }
}

/** `?since=` da consulta longa; ausente ou inválido vira null (só devolve a sequência atual). */
export function parseSince(value: unknown): number | null {
  const since = typeof value === 'string' && value ? Number(value) : NaN;
  return Number.isSafeInteger(since) && since >= 0 ? since : null;
}
