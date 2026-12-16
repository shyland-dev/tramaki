import type { LivePoll } from '@tramaki/shared';

/** Sem o `ready` nesse prazo, o proxy está segurando o SSE. */
export const READY_MS = 5_000;
/** O server manda um sinal a cada 25 s: mais que isso em silêncio, a conexão morreu. */
const SILENCE_MS = 60_000;
/** Maior que a espera do server (25 s), para a consulta não ficar presa (ex.: notebook que dormiu). */
const POLL_TIMEOUT_MS = 40_000;
export const RETRY_MS = 5_000;
/** Trocar de aba e voltar logo não derruba a conexão. */
export const HIDDEN_MS = 5_000;

export interface LiveChannelOptions {
  /** Rota do SSE; a consulta longa fica em `<url>/poll`. */
  url: string;
  /** Nome do evento SSE. */
  event: string;
  onChange: (change: string) => void;
  /** A conexão voltou e pode ter perdido avisos: recarregar o que está na tela. */
  onResync: () => void;
}

/** O proxy deste endereço segura o SSE: os próximos canais vão direto para a consulta longa. */
let sseBlocked = false;

/** Só para os testes. */
export function resetLiveChannel(): void {
  sseBlocked = false;
}

/**
 * Avisos ao vivo do server (ADR 0018). Usa SSE e troca sozinho para consulta longa (long polling)
 * quando um proxy segura a resposta, como o quick tunnel da Cloudflare do self-host sem domínio.
 *
 * Só a aba visível fica conectada: em HTTP sem TLS (self-host sem domínio) o navegador abre no máximo
 * 6 conexões por endereço, somando as abas, e 3 abas com 2 canais travariam o app. Ao voltar para a
 * aba, ela reconecta e recarrega o que está na tela.
 * Devolve a função que fecha.
 */
export function openLiveChannel({ url, event, onChange, onResync }: LiveChannelOptions) {
  if (typeof EventSource === 'undefined') return () => undefined;
  /** Conexão atual; abortada quando a aba fica escondida ou o canal fecha. */
  let session = new AbortController();
  session.abort();
  let hiding: ReturnType<typeof setTimeout> | undefined;
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Já houve conexão (ou tentativa) antes: ao conectar de novo, pode ter perdido avisos. */
  let missed = false;

  const watch = (ms: number, action: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(action, ms);
  };
  const stopSse = () => {
    clearTimeout(timer);
    source?.close();
  };

  const connect = () => {
    stopSse();
    const current = (source = new EventSource(url));
    const alive = () => watch(SILENCE_MS, connect);
    watch(READY_MS, () => void poll(true));
    current.addEventListener('ready', () => {
      alive();
      if (missed) onResync();
      missed = true;
    });
    current.addEventListener('ping', alive);
    current.addEventListener(event, (message) => {
      alive();
      onChange((message as MessageEvent<string>).data);
    });
    current.addEventListener('error', () => {
      // Resposta de erro (ex.: 502 durante um deploy): o navegador desiste. Queda de rede: ele
      // tenta de novo a cada 5 s, e o prazo maior cobre algumas tentativas.
      if (current.readyState === EventSource.CLOSED) void poll(false);
      else watch(READY_MS + 2 * RETRY_MS, () => void poll(false));
    });
  };

  /** `suspect`: o SSE abriu e ficou mudo; se a consulta funciona, o problema é o proxy. */
  const poll = async (suspect: boolean) => {
    stopSse();
    const { signal } = session;
    missed ||= suspect;
    let since: number | null = null;
    while (!signal.aborted) {
      try {
        const response = await fetch(
          since === null ? `${url}/poll` : `${url}/poll?since=${since}`,
          {
            signal: AbortSignal.any([signal, AbortSignal.timeout(POLL_TIMEOUT_MS)]),
          },
        );
        // Sem sessão ou sem acesso: não adianta insistir (o EventSource também desiste).
        if ([401, 403, 404].includes(response.status)) return;
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as LivePoll;
        if (signal.aborted) return;
        sseBlocked ||= suspect;
        if (!sseBlocked) return connect();
        if (missed || body.resync) onResync();
        missed = false;
        since = body.seq;
        for (const change of body.changes) onChange(change);
      } catch {
        if (signal.aborted) return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  };

  const pause = () => {
    session.abort();
    stopSse();
    missed = true;
  };
  const resume = () => {
    if (!session.signal.aborted) return;
    session = new AbortController();
    if (sseBlocked) void poll(false);
    else connect();
  };
  const onVisibility = () => {
    clearTimeout(hiding);
    if (document.hidden) hiding = setTimeout(pause, HIDDEN_MS);
    else resume();
  };

  document.addEventListener('visibilitychange', onVisibility);
  // Aba aberta em segundo plano: conecta quando a pessoa olhar para ela.
  if (document.hidden) missed = true;
  else resume();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(hiding);
    pause();
  };
}
