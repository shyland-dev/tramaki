import { describe, expect, it, vi } from 'vitest';
import { authorize, touchEditor } from './collab.ts';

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
