import { randomBytes } from 'node:crypto';
import { schema } from '@tramaki/db';
import { ORIGIN, type TestApp } from './test-app.js';

export const AGENT_REDIRECT_URI = 'http://127.0.0.1:33418/callback';
// Par de PKCE do exemplo da RFC 7636.
const CODE_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CODE_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

/**
 * Cadastra um cliente OAuth público ligado ao /mcp (o CIMD de verdade exige um host público).
 * Devolve o client_id.
 */
export async function registerAgentClient(t: TestApp, name = 'Agente de teste'): Promise<string> {
  const clientId = `test-agent-${randomBytes(4).toString('hex')}`;
  await t.db.insert(schema.oauthClient).values({
    id: randomBytes(8).toString('hex'),
    clientId,
    name,
    redirectUris: [AGENT_REDIRECT_URI],
    tokenEndpointAuthMethod: 'none',
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    requirePKCE: true,
    createdAt: new Date(),
  });
  await t.db.insert(schema.oauthClientResource).values({
    id: randomBytes(8).toString('hex'),
    clientId,
    resourceId: `${ORIGIN}/mcp`,
    createdAt: new Date(),
  });
  return clientId;
}

export function authorizeQuery(clientId: string, scope: string): URLSearchParams {
  return new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: AGENT_REDIRECT_URI,
    scope,
    state: 'abc',
    code_challenge: CODE_CHALLENGE,
    code_challenge_method: 'S256',
    resource: `${ORIGIN}/mcp`,
  });
}

/**
 * Fluxo OAuth completo de um agente para uma pessoa já logada (cookie): authorize, consentimento
 * e troca do code. Devolve o access token (JWT para o recurso /mcp).
 */
export async function connectAgent(
  t: TestApp,
  cookie: string,
  scope: string,
  clientId?: string,
): Promise<string> {
  const client = clientId ?? (await registerAgentClient(t));
  const authorize = await fetch(
    `${t.url}/api/auth/oauth2/authorize?${authorizeQuery(client, scope)}`,
    { headers: { cookie } },
  );
  const consent = new URL(((await authorize.json()) as { url: string }).url, ORIGIN);
  const accepted = await t.request('POST', '/api/auth/oauth2/consent', {
    cookie,
    body: { accept: true, oauth_query: consent.search.slice(1) },
  });
  const callback = new URL(((await accepted.json()) as { url: string }).url);
  const token = await fetch(`${t.url}/api/auth/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: callback.searchParams.get('code')!,
      redirect_uri: AGENT_REDIRECT_URI,
      client_id: client,
      code_verifier: CODE_VERIFIER,
      resource: `${ORIGIN}/mcp`,
    }),
  });
  if (!token.ok) throw new Error(`token falhou: ${token.status} ${await token.text()}`);
  return ((await token.json()) as { access_token: string }).access_token;
}
