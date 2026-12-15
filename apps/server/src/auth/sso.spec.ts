import { randomBytes } from 'node:crypto';
import { and, eq, schema } from '@tramaki/db';
import type { AuditEvent, SsoProviderView } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testIdpMetadata } from '../testing/saml-fixture.js';
import { createTestApp, hasDatabase, ORIGIN, type TestApp } from '../testing/test-app.js';
import { joinByVerifiedDomain } from './sso-provisioning.js';

const suffix = () => randomBytes(4).toString('hex');

// SSO por workspace (ADR 0026): cadastro por admin/dono, domínio provado por DNS e entrada pelo domínio.
describe.skipIf(!hasDatabase)('SSO (integração)', () => {
  let t: TestApp;
  type Person = Awaited<ReturnType<TestApp['signUp']>>;
  let owner: Person;
  let editor: Person;
  let workspaceId: string;
  let base: string;
  const domain = `empresa-${suffix()}.com.br`;

  const json = async <T>(response: Response) => (await response.json()) as T;
  const as = (person: Person, method: string, path: string, body?: unknown) =>
    t.request(method, `${base}${path}`, { cookie: person.cookie, body });

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('Dona');
    const ws = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Empresa', slug: `sso-${suffix()}` },
      }),
    );
    workspaceId = ws.id;
    base = `/api/workspaces/${workspaceId}/sso`;
    editor = await t.signUp('Edu');
    const invite = await json<{ id: string }>(
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: owner.cookie,
        body: { email: editor.email, role: 'editor', organizationId: workspaceId },
      }),
    );
    await t.request('POST', '/api/auth/organization/accept-invitation', {
      cookie: editor.cookie,
      body: { invitationId: invite.id },
    });
  });
  afterAll(() => t?.close());

  it('só admin e dono mexem no SSO', async () => {
    expect((await as(editor, 'GET', '/providers')).status).toBe(403);
    const created = await as(editor, 'POST', '/providers', {
      type: 'saml',
      domain,
      metadata: testIdpMetadata(),
    });
    expect(created.status).toBe(403);
  });

  it('não aceita provedor sem workspace nem emissor OIDC fora da internet', async () => {
    const personal = await t.request('POST', '/api/auth/sso/register', {
      cookie: owner.cookie,
      body: { providerId: `p-${suffix()}`, issuer: 'https://idp.example.com', domain },
    });
    expect(personal.status).toBe(400);
    const local = await as(owner, 'POST', '/providers', {
      type: 'oidc',
      domain,
      issuer: 'https://127.0.0.1:9999',
      clientId: 'id',
      clientSecret: 'segredo',
    });
    expect(local.status).toBe(400);
    const plain = await as(owner, 'POST', '/providers', {
      type: 'oidc',
      domain,
      issuer: 'http://idp.example.com',
      clientId: 'id',
      clientSecret: 'segredo',
    });
    expect(plain.status).toBe(400);
  });

  it('cadastra SAML, pede o TXT no DNS e só loga depois do domínio verificado', async () => {
    const created = await as(owner, 'POST', '/providers', {
      type: 'saml',
      domain,
      defaultRole: 'editor',
      metadata: testIdpMetadata(),
    });
    expect(created.status).toBe(201);
    const { providerId } = await json<{ providerId: string }>(created);

    const [provider] = await json<SsoProviderView[]>(await as(owner, 'GET', '/providers'));
    expect(provider).toMatchObject({
      providerId,
      type: 'saml',
      domain,
      domainVerified: false,
      defaultRole: 'editor',
      callbackUrl: `${ORIGIN}/api/auth/sso/saml2/sp/acs/${providerId}`,
    });
    expect(provider!.dnsRecord?.name).toBe(`_tramaki-sso-${providerId}.${domain}`);
    expect(provider!.dnsRecord?.value.length).toBeGreaterThan(10);
    expect(JSON.stringify(provider)).not.toContain('BEGIN');

    const signIn = () =>
      t.request('POST', '/api/auth/sign-in/sso', {
        body: { email: `ana@${domain}`, callbackURL: `${ORIGIN}/` },
      });
    expect((await signIn()).ok).toBe(false);

    // O DNS do domínio de teste não existe: a verificação falha sem marcar nada.
    expect((await as(owner, 'POST', `/providers/${providerId}/verify`)).ok).toBe(false);

    // Como se o TXT tivesse sido encontrado.
    await t.db
      .update(schema.ssoProvider)
      .set({ domainVerified: true })
      .where(eq(schema.ssoProvider.providerId, providerId));
    const started = await signIn();
    expect(started.status).toBe(200);
    const { url } = await json<{ url: string }>(started);
    expect(url.startsWith('https://idp.example.com/saml/sso?SAMLRequest=')).toBe(true);
  });

  it('quem tem email confirmado do domínio entra no workspace com o papel padrão', async () => {
    const ana = await t.signUp('Ana', `ana-${suffix()}@${domain}`);
    const person = { id: ana.userId, name: 'Ana', email: ana.email, emailVerified: false };
    expect(await joinByVerifiedDomain(t.db, person)).toEqual([]);

    const joined = await joinByVerifiedDomain(t.db, { ...person, emailVerified: true });
    expect(joined).toEqual([workspaceId]);
    expect(await joinByVerifiedDomain(t.db, { ...person, emailVerified: true })).toEqual([]);
    const [row] = await t.db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, ana.userId)));
    expect(row?.role).toBe('editor');

    const events = await json<AuditEvent[]>(
      await t.request('GET', `/api/workspaces/${workspaceId}/activity`, { cookie: owner.cookie }),
    );
    expect(
      events.find((event) => event.action === 'member.joined' && event.target.label === 'Ana')
        ?.data,
    ).toMatchObject({ role: 'editor', via: 'sso' });
  });

  it('convite pendente decide o papel: o SSO não passa na frente', async () => {
    const bia = await t.signUp('Bia', `bia-${suffix()}@${domain}`);
    await t.request('POST', '/api/auth/organization/invite-member', {
      cookie: owner.cookie,
      body: { email: bia.email, role: 'reviewer', organizationId: workspaceId },
    });
    const joined = await joinByVerifiedDomain(t.db, {
      id: bia.userId,
      name: 'Bia',
      email: bia.email,
      emailVerified: true,
    });
    expect(joined).toEqual([]);
  });

  it('no login pelo SSO vale o provedor do próprio domínio, não o de outro', async () => {
    const [mine] = await json<SsoProviderView[]>(await as(owner, 'GET', '/providers'));
    const other = await json<{ providerId: string }>(
      await as(owner, 'POST', '/providers', {
        type: 'saml',
        domain: `outra-${suffix()}.com`,
        metadata: testIdpMetadata('https://outra.example.com/saml'),
      }),
    );
    await t.db
      .update(schema.ssoProvider)
      .set({ domainVerified: true })
      .where(eq(schema.ssoProvider.providerId, other.providerId));
    const carol = await t.signUp('Carol', `carol-${suffix()}@${domain}`);
    const person = { id: carol.userId, name: 'Carol', email: carol.email, emailVerified: false };
    // Provedor de outro domínio afirmando um email deste domínio: não entra.
    expect(await joinByVerifiedDomain(t.db, person, other.providerId)).toEqual([]);
    expect(await joinByVerifiedDomain(t.db, person, mine!.providerId)).toEqual([workspaceId]);
    await as(owner, 'DELETE', `/providers/${other.providerId}`);
  });

  it('remover o provedor tira o SSO do domínio', async () => {
    const [provider] = await json<SsoProviderView[]>(await as(owner, 'GET', '/providers'));
    expect((await as(owner, 'DELETE', `/providers/${provider!.providerId}`)).status).toBe(204);
    expect(await json<SsoProviderView[]>(await as(owner, 'GET', '/providers'))).toEqual([]);
    expect((await as(owner, 'DELETE', `/providers/${provider!.providerId}`)).status).toBe(404);
  });
});
