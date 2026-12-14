import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAgent } from '../testing/agent.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

describe.skipIf(!hasDatabase)('Rate limit do /mcp (integração)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ mcpRateLimit: 2 });
  });

  afterAll(async () => {
    await t?.close();
  });

  const toolsList = async (token: string) => {
    const response = await fetch(`${t.url}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    await response.arrayBuffer();
    return response;
  };

  it('passa do limite: 429 com Retry-After, só para aquele agente', async () => {
    const ana = await connectAgent(t, (await t.signUp('Ana')).cookie, 'wiki:read');
    const bia = await connectAgent(t, (await t.signUp('Bia')).cookie, 'wiki:read');
    expect((await toolsList(ana)).status).toBe(200);
    expect((await toolsList(ana)).status).toBe(200);
    const blocked = await toolsList(ana);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await toolsList(bia)).status).toBe(200);
  });
});
