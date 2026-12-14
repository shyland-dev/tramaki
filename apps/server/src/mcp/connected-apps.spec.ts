import type { ConnectedApps } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAgent, registerAgentClient } from '../testing/agent.js';
import { createTestApp, hasDatabase, type TestApp } from '../testing/test-app.js';

describe.skipIf(!hasDatabase)('Apps conectados (integração)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  /** tools/list direto no /mcp: devolve o status HTTP. */
  async function mcpStatus(token: string): Promise<number> {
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
    return response.status;
  }

  const list = async (cookie: string) =>
    (await (await t.request('GET', '/api/me/agents', { cookie })).json()) as ConnectedApps;

  const revoke = (cookie: string, clientId: string) =>
    t.request('DELETE', `/api/me/agents?clientId=${encodeURIComponent(clientId)}`, { cookie });

  it('lista o app autorizado com a URL do MCP e os scopes', async () => {
    const person = await t.signUp('Ana');
    const clientId = await registerAgentClient(t, 'Claude Code');
    await connectAgent(t, person.cookie, 'wiki:read wiki:draft', clientId);

    const result = await list(person.cookie);
    expect(result.mcpUrl).toBe('http://localhost/mcp');
    expect(result.apps).toEqual([
      expect.objectContaining({
        clientId,
        name: 'Claude Code',
        scopes: ['wiki:read', 'wiki:draft'],
      }),
    ]);
    // Outra pessoa não vê o app de Ana.
    expect((await list((await t.signUp('Bia')).cookie)).apps).toEqual([]);
  });

  it('revogar derruba o token na hora e tira o app da lista', async () => {
    const person = await t.signUp('Caio');
    const clientId = await registerAgentClient(t);
    const token = await connectAgent(t, person.cookie, 'wiki:read', clientId);
    expect(await mcpStatus(token)).toBe(200);

    // Outra pessoa não revoga o app de Caio.
    expect((await revoke((await t.signUp('Duda')).cookie, clientId)).status).toBe(404);
    expect(await mcpStatus(token)).toBe(200);

    expect((await revoke(person.cookie, clientId)).status).toBe(204);
    expect(await mcpStatus(token)).toBe(401);
    expect((await list(person.cookie)).apps).toEqual([]);
    expect((await revoke(person.cookie, clientId)).status).toBe(404);

    // Conectar de novo volta a funcionar.
    expect(await mcpStatus(await connectAgent(t, person.cookie, 'wiki:read', clientId))).toBe(200);
  });

  it('exige login', async () => {
    expect((await t.request('GET', '/api/me/agents')).status).toBe(401);
  });
});
