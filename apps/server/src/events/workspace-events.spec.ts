import { randomBytes } from 'node:crypto';
import type { LivePoll } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';
import { CHANGE_DELAY_MS } from './workspace-events.js';

describe.skipIf(!hasDatabase)('SSE do workspace (#162, integração)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const created = await t.request('POST', '/api/auth/organization/create', {
      cookie: owner.cookie,
      body: { name: 'Docs', slug: `sse-${randomBytes(4).toString('hex')}` },
    });
    workspaceId = ((await created.json()) as { id: string }).id;
  });
  afterAll(() => t?.close());

  it('membro recebe o aviso da categoria quando um space é criado', async () => {
    const abort = new AbortController();
    const response = await fetch(`${t.url}/api/workspaces/${workspaceId}/events`, {
      headers: { cookie: owner.cookie },
      signal: abort.signal,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    try {
      await t.request('POST', `/api/workspaces/${workspaceId}/spaces`, {
        cookie: owner.cookie,
        body: { name: 'Guia' },
      });

      // Antes pode chegar o aviso da criação do workspace (categoria "workspace").
      let received = '';
      while (!received.includes('data: pages')) {
        const { value, done } = await reader.read();
        if (done) break;
        received += value;
      }
      // Só a categoria, nunca o conteúdo.
      expect(received).toContain('event: change\ndata: pages\n\n');
    } finally {
      abort.abort();
    }
  });

  it('consulta longa: espera o aviso, e o que houve entre duas consultas não se perde', async () => {
    const path = `/api/workspaces/${workspaceId}/events/poll`;
    const poll = async (since?: number) => {
      const query = since === undefined ? '' : `?since=${since}`;
      const response = await t.request('GET', path + query, { cookie: owner.cookie });
      expect(response.status).toBe(200);
      return (await response.json()) as LivePoll;
    };
    const createSpace = (name: string) =>
      t.request('POST', `/api/workspaces/${workspaceId}/spaces`, {
        cookie: owner.cookie,
        body: { name },
      });
    await new Promise((resolve) => setTimeout(resolve, 2 * CHANGE_DELAY_MS));
    const first = await poll();
    expect(first).toMatchObject({ changes: [], resync: false });

    // Fica aberta até o aviso chegar.
    const started = Date.now();
    const waiting = poll(first.seq);
    await createSpace('Um');
    const second = await waiting;
    expect(second.changes).toEqual(['pages']);
    expect(Date.now() - started).toBeGreaterThanOrEqual(CHANGE_DELAY_MS);

    // Ninguém esperando: a consulta seguinte devolve na hora.
    await createSpace('Dois');
    await new Promise((resolve) => setTimeout(resolve, 2 * CHANGE_DELAY_MS));
    const third = await poll(second.seq);
    expect(third.changes).toEqual(['pages']);
    expect(third.seq).toBeGreaterThan(second.seq);

    // Sequência de antes de um restart do server: o web precisa recarregar tudo.
    expect((await poll(1)).resync).toBe(true);
  });

  it('quem não é membro não escuta', async () => {
    const stranger = await t.signUp('Estranho');
    const response = await fetch(`${t.url}/api/workspaces/${workspaceId}/events`, {
      headers: { cookie: stranger.cookie },
    });
    // Como no resto da API: para quem não é membro, o workspace não existe.
    expect(response.status).toBe(404);
    const poll = await t.request('GET', `/api/workspaces/${workspaceId}/events/poll`, {
      cookie: stranger.cookie,
    });
    expect(poll.status).toBe(404);
  });
});
