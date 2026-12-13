import { describe, expect, it, vi } from 'vitest';
import { authorize, createCollab, touchEditor } from './collab.ts';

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
