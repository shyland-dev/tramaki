/**
 * Limite simples em memória, por janela fixa de 1 minuto. Um processo só (o server não escala
 * horizontalmente hoje); se escalar, isto vai para o Postgres ou para o proxy.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Conta um pedido. Devolve os segundos até liberar, ou 0 se o pedido pode seguir. */
  hit(key: string): number {
    const now = this.now();
    const current = this.windows.get(key);
    if (!current || current.resetAt <= now) {
      this.prune(now);
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    current.count += 1;
    return current.count > this.limit ? Math.ceil((current.resetAt - now) / 1000) : 0;
  }

  private prune(now: number): void {
    for (const [key, window] of this.windows) if (window.resetAt <= now) this.windows.delete(key);
  }
}
