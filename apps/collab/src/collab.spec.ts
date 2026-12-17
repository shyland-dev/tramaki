import { describe, expect, it, vi } from 'vitest';
import { AccessDenied, authorize, createCollab, touchEditor } from './collab.ts';

const access = {
  sessionId: 's1',
  workspaceId: 'w',
  pageId: 'p',
  user: { id: 'u', name: 'Ana' },
  readOnly: false,
};

describe('authorize', () => {
  it('repassa o cookie ao server e devolve o acesso', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(access)));
    const result = await authorize(
      { serverUrl: 'http://server:3000', fetch },
      'session:s1',
      'tramaki=abc',
    );
    expect(result).toEqual(access);
    expect(fetch).toHaveBeenCalledWith('http://server:3000/api/collab/sessions/s1/access', {
      headers: { cookie: 'tramaki=abc' },
    });
  });

  it('recusa documento fora do padrão, sem cookie ou negado pelo server', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 404 }));
    const options = { serverUrl: 'http://server:3000', fetch };
    await expect(authorize(options, 'outra-coisa', 'c')).rejects.toThrow();
    await expect(authorize(options, 'session:s1', null)).rejects.toThrow();
    await expect(authorize(options, 'session:s1', 'c')).rejects.toThrow('Sem permissão');
    fetch.mockResolvedValueOnce(new Response('{}', { status: 409 }));
    await expect(authorize(options, 'session:s1', 'c')).rejects.toThrow('Sessão finalizada');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('server fora do ar não conta como acesso negado', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 502 }));
    const error = await authorize(
      { serverUrl: 'http://server:3000', fetch },
      'session:s1',
      'c',
    ).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AccessDenied);
  });
});

describe('recheck', () => {
  it('fecha quem perdeu o acesso, atualiza o papel e poupa quem o server não respondeu', async () => {
    const answers: Record<string, () => Response> = {
      ana: () => new Response(JSON.stringify({ ...access, readOnly: true })),
      bia: () => new Response('{}', { status: 401 }),
      caio: () => new Response('', { status: 503 }),
    };
    const { server, recheck } = createCollab({
      db: {} as never,
      serverUrl: 'http://server:3000',
      secret: 'x'.repeat(32),
      port: 0,
      closeDelayMs: 1000,
      fetch: vi.fn(async (_url, init) =>
        answers[(init?.headers as { cookie: string }).cookie]!(),
      ) as never,
    });
    const connect = (cookie: string) => ({
      context: { access, cookie },
      readOnly: false,
      close: vi.fn(),
      webSocket: { close: vi.fn() },
    });
    const [ana, bia, caio] = [connect('ana'), connect('bia'), connect('caio')];
    server.hocuspocus.documents.set('session:s1', {
      getConnections: () => [ana, bia, caio],
    } as never);

    expect(await recheck()).toBe(1);
    expect(ana.readOnly).toBe(true);
    expect(ana.close).not.toHaveBeenCalled();
    expect(bia.close).toHaveBeenCalled();
    expect(bia.webSocket.close).toHaveBeenCalled();
    expect(caio.close).not.toHaveBeenCalled();
  });
});

describe('touchEditor', () => {
  it('quem edita de novo vai para o fim (o último é o autor da revisão)', () => {
    expect(touchEditor([], 'ana')).toEqual(['ana']);
    expect(touchEditor(['ana', 'bia'], 'ana')).toEqual(['bia', 'ana']);
    expect(touchEditor(['ana', 'bia'], 'bia')).toEqual(['ana', 'bia']);
  });
});

describe('sweep', () => {
  it('agenda o fechamento das sessões sem ninguém, sem reiniciar o prazo das já agendadas', async () => {
    vi.useFakeTimers();
    const rows = [{ id: 's1' }, { id: 's2' }];
    const db = { select: () => ({ from: () => ({ where: async () => rows }) }) };
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const { sweep } = createCollab({
      db: db as never,
      serverUrl: 'http://server:3000',
      secret: 'x'.repeat(32),
      port: 0,
      closeDelayMs: 1000,
      fetch,
    });
    expect(await sweep()).toBe(2);
    await vi.advanceTimersByTimeAsync(600);
    // Segunda varredura no meio do prazo: as duas já estão agendadas e não ganham prazo novo.
    expect(await sweep()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(
      'http://server:3000/api/internal/collab/sessions/s1/close',
      expect.objectContaining({ method: 'POST' }),
    );
    // Fechadas, saem da agenda: se o banco ainda as listasse, voltariam a ser agendadas.
    expect(await sweep()).toBe(2);
    vi.useRealTimers();
  });
});
