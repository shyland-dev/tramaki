import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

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

  it('quem não é membro não escuta', async () => {
    const stranger = await t.signUp('Estranho');
    const response = await fetch(`${t.url}/api/workspaces/${workspaceId}/events`, {
      headers: { cookie: stranger.cookie },
    });
    // Como no resto da API: para quem não é membro, o workspace não existe.
    expect(response.status).toBe(404);
  });
});
