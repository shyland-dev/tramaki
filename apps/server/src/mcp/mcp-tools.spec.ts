import type { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { type Agent, registerTools, type ToolServices } from './mcp-tools.js';

/** Nomes das tools registradas para um conjunto de scopes (sem banco: só o registro). */
function toolsFor(scopes: string[]): string[] {
  const names: string[] = [];
  const server = { registerTool: (name: string) => names.push(name) } as unknown as McpServer;
  const agent: Agent = {
    userId: 'u1',
    actor: { type: 'agent', id: 'u1', name: 'Agente (por Ana)' },
    scopes: new Set(scopes),
  };
  registerTools(server, agent, {} as ToolServices);
  return names.sort();
}

describe('tools do MCP', () => {
  it('cada scope libera só as suas tools', () => {
    expect(toolsFor([])).toEqual([]);
    expect(toolsFor(['wiki:read'])).toEqual([
      'get_workspace_map',
      'list_revisions',
      'list_workspaces',
      'read_page',
      'search_pages',
    ]);
    expect(toolsFor(['wiki:draft'])).toEqual(['create_page', 'update_page']);
    expect(toolsFor(['promotion:request'])).toEqual(['request_publication']);
  });

  // Regra 3: agentes leem as duas camadas, mas só escrevem no Staging e só pedem publicação.
  it('nenhuma tool aprova, recusa ou edita a Produção, mesmo com todos os scopes', () => {
    const all = toolsFor(['openid', 'wiki:read', 'wiki:draft', 'promotion:request']);
    expect(all).toEqual([
      'create_page',
      'get_workspace_map',
      'list_revisions',
      'list_workspaces',
      'read_page',
      'request_publication',
      'search_pages',
      'update_page',
    ]);
    for (const name of all)
      expect(name).not.toMatch(/approve|reject|decide|publish_now|production/);
  });
});
