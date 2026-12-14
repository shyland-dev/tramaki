import { randomBytes } from 'node:crypto';
import { schema } from '@tramaki/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestApp,
  hasDatabase,
  ORIGIN,
  type TestApp,
  uniqueEmail,
} from '../testing/test-app.js';
import { mcpResource } from './auth.js';

describe('mcpResource', () => {
  it('liga o MCP em HTTPS e em localhost', () => {
    expect(mcpResource({ PUBLIC_URL: 'https://wiki.example.com' })).toBe(
      'https://wiki.example.com/mcp',
    );
    expect(mcpResource({ PUBLIC_URL: 'http://localhost:4200' })).toBe('http://localhost:4200/mcp');
    expect(mcpResource({ PUBLIC_URL: 'http://127.0.0.1:8080' })).toBe('http://127.0.0.1:8080/mcp');
  });

  it('desliga o MCP em HTTP fora do localhost (OAuth 2.1 exige HTTPS)', () => {
    expect(mcpResource({ PUBLIC_URL: 'http://192.168.0.10:8080' })).toBeUndefined();
  });
});

// Integração com Postgres real: roda quando DATABASE_URL existe (CI e `pnpm db:up` no local).
describe.skipIf(!hasDatabase)('OAuth para clientes MCP (integração)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    // Cada app de teste usa um BETTER_AUTH_SECRET novo: a chave JWKS de outra execução
    // não decifra mais (ela é cifrada com o segredo).
    await t.db.delete(schema.jwks);
  });
  afterAll(() => t?.close());

  it('publica os metadados do recurso protegido (RFC 9728) na raiz', async () => {
    const response = await t.request('GET', '/.well-known/oauth-protected-resource/mcp');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      resource: `${ORIGIN}/mcp`,
      authorization_servers: [`${ORIGIN}/api/auth`],
    });
    expect(body.scopes_supported).toEqual(['wiki:read', 'wiki:draft', 'promotion:request']);
  });

  it('publica os metadados do authorization server (RFC 8414) com CIMD e sem DCR', async () => {
    const response = await t.request('GET', '/.well-known/oauth-authorization-server/api/auth');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      issuer: `${ORIGIN}/api/auth`,
      authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
      token_endpoint: `${ORIGIN}/api/auth/oauth2/token`,
      client_id_metadata_document_supported: true,
      code_challenge_methods_supported: ['S256'],
    });
    expect(body.registration_endpoint).toBeUndefined();
    expect(body.scopes_supported).toEqual(
      expect.arrayContaining(['wiki:read', 'wiki:draft', 'promotion:request']),
    );
  });

  it('publica o JWKS para validar os access tokens', async () => {
    const response = await t.request('GET', '/api/auth/jwks');
    expect(response.status).toBe(200);
    expect((await response.json()).keys.length).toBeGreaterThan(0);
  });

  it('recusa um client_id CIMD cujo documento não pode ser buscado', async () => {
    const response = await fetch(
      `${t.url}/api/auth/oauth2/authorize?${authorizeQuery('https://agent.example.com/client.json')}`,
      { redirect: 'manual' },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('invalid_client');
  });

  // Fluxo completo com um cliente público já cadastrado (o CIMD de verdade exige um host
  // público): login pelo web com a query assinada, consentimento, troca do code com PKCE e
  // um access token JWT ligado ao recurso /mcp.
  it('login, consentimento e token com PKCE para o recurso /mcp', async () => {
    const clientId = `test-agent-${randomBytes(4).toString('hex')}`;
    await t.db.insert(schema.oauthClient).values({
      id: randomBytes(8).toString('hex'),
      clientId,
      name: 'Agente de teste',
      redirectUris: [REDIRECT_URI],
      tokenEndpointAuthMethod: 'none',
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      requirePKCE: true,
      createdAt: new Date(),
    });
    // Clientes registrados (CIMD) já nascem ligados ao /mcp; aqui o vínculo é manual.
    await t.db.insert(schema.oauthClientResource).values({
      id: randomBytes(8).toString('hex'),
      clientId,
      resourceId: `${ORIGIN}/mcp`,
      createdAt: new Date(),
    });
    const email = uniqueEmail('agent-owner');
    await t.signUp('Dona do agente', email);

    // Sem sessão, o authorize manda para o login do web com a query assinada. Com fetch
    // (Sec-Fetch-Mode: cors) o redirect vem em JSON; numa navegação do browser, é um 302.
    const authorize = await fetch(`${t.url}/api/auth/oauth2/authorize?${authorizeQuery(clientId)}`);
    expect(authorize.status).toBe(200);
    const login = new URL(((await authorize.json()) as { url: string }).url, ORIGIN);
    expect(login.pathname).toBe('/login');
    expect(login.searchParams.get('sig')).toBeTruthy();

    // O web entra com a oauth_query (plugin oauthProviderClient) e segue para o consentimento.
    const signIn = await t.request('POST', '/api/auth/sign-in/email', {
      body: { email, password: 'senha-segura-123', oauth_query: login.search.slice(1) },
    });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const afterLogin = (await signIn.json()) as { url: string };
    const consent = new URL(afterLogin.url, ORIGIN);
    expect(consent.pathname).toBe('/consent');
    expect(consent.searchParams.get('scope')).toBe('wiki:read');

    const accepted = await t.request('POST', '/api/auth/oauth2/consent', {
      cookie,
      body: { accept: true, oauth_query: consent.search.slice(1) },
    });
    expect(accepted.status).toBe(200);
    const callback = new URL(((await accepted.json()) as { url: string }).url);
    expect(`${callback.origin}${callback.pathname}`).toBe(REDIRECT_URI);
    expect(callback.searchParams.get('state')).toBe('abc');
    const code = callback.searchParams.get('code')!;

    const token = await fetch(`${t.url}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: CODE_VERIFIER,
        resource: `${ORIGIN}/mcp`,
      }),
    });
    expect(token.status).toBe(200);
    const body = (await token.json()) as { access_token: string; scope: string };
    expect(body.scope).toBe('wiki:read');
    const claims = JSON.parse(
      Buffer.from(body.access_token.split('.')[1]!, 'base64url').toString(),
    ) as { aud: string | string[]; azp: string; scope: string };
    expect([claims.aud].flat()).toContain(`${ORIGIN}/mcp`);
    expect(claims.azp).toBe(clientId);
  });
});

const REDIRECT_URI = 'http://127.0.0.1:33418/callback';
// Par de PKCE do exemplo da RFC 7636.
const CODE_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

function authorizeQuery(clientId: string): URLSearchParams {
  return new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: 'wiki:read',
    state: 'abc',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
    resource: `${ORIGIN}/mcp`,
  });
}
