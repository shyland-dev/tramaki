import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { isPublicRoutableHost } from '@better-auth/core/utils/host';
import { AuthService, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { and, desc, eq, schema, type Db } from '@tramaki/db';
import {
  ssoProviderCreateSchema,
  type SsoDefaultRole,
  type SsoProviderView,
} from '@tramaki/shared';
import { APIError } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { recordAudit, userActor } from '../audit/audit.js';
import { parseBody } from '../common/validation.js';
import { DB } from '../db/db.token.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import type { Auth } from './auth.js';
import { SSO_DNS_PREFIX } from './auth.js';
import { isSsoRole } from './sso-provisioning.js';

const DISCOVERY_TIMEOUT_MS = 10_000;

/** Endpoints do documento de descoberta do OIDC (só https e host público: nada de SSRF). */
interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
  token_endpoint_auth_methods_supported?: string[];
}

/** Primeiro atributo `name` da primeira tag `tag` (com ou sem prefixo de namespace). */
function xmlAttribute(xml: string, tag: string, name: string, filter?: string): string | null {
  const tags = xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>`, 'g')) ?? [];
  for (const element of tags) {
    if (filter && !element.includes(filter)) continue;
    const value = new RegExp(`\\b${name}="([^"]+)"`).exec(element)?.[1];
    if (value) return value;
  }
  return null;
}

/**
 * SSO por workspace (ADR 0026): admin e dono cadastram provedores OIDC/SAML, provam o domínio por
 * DNS e removem. O login em si (/api/auth/sign-in/sso e callbacks) é do plugin do Better Auth.
 */
@Controller('workspaces/:workspaceId/sso')
export class SsoController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: WorkspaceAccess,
    private readonly auth: AuthService<Auth>,
  ) {}

  private get baseUrl(): string {
    return this.auth.instance.options.baseURL as string;
  }

  @Get('providers')
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Req() req: Request,
  ): Promise<SsoProviderView[]> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const { ssoProvider } = schema;
    const rows = await this.db
      .select()
      .from(ssoProvider)
      .where(eq(ssoProvider.workspaceId, workspaceId))
      .orderBy(desc(ssoProvider.createdAt));
    return Promise.all(
      rows.map(async (row) => {
        const type = row.samlConfig ? 'saml' : 'oidc';
        let dnsRecord: SsoProviderView['dnsRecord'] = null;
        if (!row.domainVerified) {
          // Devolve o token ativo (ou cria um novo, válido por 7 dias).
          const { domainVerificationToken } = await this.call(() =>
            this.auth.api.requestDomainVerification({
              body: { providerId: row.providerId },
              headers: fromNodeHeaders(req.headers),
            }),
          );
          dnsRecord = {
            name: `_${SSO_DNS_PREFIX}-${row.providerId}.${row.domain}`,
            value: domainVerificationToken,
          };
        }
        return {
          providerId: row.providerId,
          type,
          issuer: row.issuer,
          domain: row.domain,
          domainVerified: row.domainVerified,
          defaultRole: (isSsoRole(row.defaultRole) ? row.defaultRole : 'viewer') as SsoDefaultRole,
          ...this.urls(type, row.providerId),
          dnsRecord,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    );
  }

  @Post('providers')
  async create(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ providerId: string }> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const input = parseBody(ssoProviderCreateSchema, body);
    // Vai para o registro TXT `_tramaki-sso-<id>.<domínio>`: curto e só [a-z0-9-].
    const providerId = `sso-${randomBytes(5).toString('hex')}`;
    const common = {
      providerId,
      domain: input.domain,
      organizationId: workspaceId,
      defaultRole: input.defaultRole,
    };
    const headers = fromNodeHeaders(req.headers);

    if (input.type === 'oidc') {
      const doc = await this.discover(input.issuer);
      const methods = doc.token_endpoint_auth_methods_supported ?? [];
      await this.call(() =>
        this.auth.api.registerSSOProvider({
          headers,
          body: {
            ...common,
            issuer: doc.issuer,
            oidcConfig: {
              clientId: input.clientId,
              clientSecret: input.clientSecret,
              skipDiscovery: true,
              discoveryEndpoint: `${input.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
              authorizationEndpoint: doc.authorization_endpoint,
              tokenEndpoint: doc.token_endpoint,
              userInfoEndpoint: doc.userinfo_endpoint,
              jwksEndpoint: doc.jwks_uri,
              tokenEndpointAuthentication:
                methods.length && !methods.includes('client_secret_basic')
                  ? 'client_secret_post'
                  : 'client_secret_basic',
              scopes: ['openid', 'email', 'profile'],
              pkce: true,
            },
          },
        }),
      );
    } else {
      const entryPoint = xmlAttribute(
        input.metadata,
        'SingleSignOnService',
        'Location',
        'HTTP-Redirect',
      );
      if (!xmlAttribute(input.metadata, 'EntityDescriptor', 'entityID') || !entryPoint)
        throw new BadRequestException(
          'Metadados SAML sem entityID ou sem SingleSignOnService (HTTP-Redirect)',
        );
      const { callbackUrl, metadataUrl } = this.urls('saml', providerId);
      await this.call(() =>
        this.auth.api.registerSSOProvider({
          headers,
          body: {
            ...common,
            // No SAML, o issuer identifica o nosso lado (SP).
            issuer: metadataUrl!,
            samlConfig: {
              entryPoint,
              callbackUrl,
              audience: metadataUrl!,
              idpMetadata: { metadata: input.metadata },
              spMetadata: { entityID: metadataUrl! },
            },
          },
        }),
      );
    }
    await recordAudit(this.db, {
      workspaceId,
      actor: userActor(session.user),
      action: 'workspace.updated',
      target: { type: 'workspace', id: workspaceId, label: input.domain },
      data: { changes: ['sso'], sso: 'added', type: input.type, domain: input.domain },
    });
    return { providerId };
  }

  /** Confere o registro TXT no DNS; depois disso o login por SSO do domínio passa a valer. */
  @Post('providers/:providerId/verify')
  @HttpCode(200)
  async verify(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string,
    @Req() req: Request,
  ): Promise<{ verified: true }> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    await this.provider(workspaceId, providerId);
    await this.call(() =>
      this.auth.api.verifyDomain({ body: { providerId }, headers: fromNodeHeaders(req.headers) }),
    );
    return { verified: true };
  }

  @Delete('providers/:providerId')
  @HttpCode(204)
  async remove(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const provider = await this.provider(workspaceId, providerId);
    await this.call(() =>
      this.auth.api.deleteSSOProvider({
        body: { providerId },
        headers: fromNodeHeaders(req.headers),
      }),
    );
    await recordAudit(this.db, {
      workspaceId,
      actor: userActor(session.user),
      action: 'workspace.updated',
      target: { type: 'workspace', id: workspaceId, label: provider.domain },
      data: { changes: ['sso'], sso: 'removed', domain: provider.domain },
    });
  }

  /** Provedor deste workspace; de outro workspace é 404, como se não existisse. */
  private async provider(workspaceId: string, providerId: string) {
    const { ssoProvider } = schema;
    const [row] = await this.db
      .select({ domain: ssoProvider.domain })
      .from(ssoProvider)
      .where(and(eq(ssoProvider.workspaceId, workspaceId), eq(ssoProvider.providerId, providerId)))
      .limit(1);
    if (!row) throw new NotFoundException('Provedor de SSO não encontrado');
    return row;
  }

  private urls(type: 'oidc' | 'saml', providerId: string) {
    const api = `${this.baseUrl}/api/auth/sso`;
    return type === 'oidc'
      ? { callbackUrl: `${api}/callback/${providerId}`, metadataUrl: null }
      : {
          callbackUrl: `${api}/saml2/sp/acs/${providerId}`,
          metadataUrl: `${api}/saml2/sp/metadata?providerId=${providerId}`,
        };
  }

  /** Lê `<issuer>/.well-known/openid-configuration`, só de host público e com https. */
  private async discover(issuer: string): Promise<OidcDiscovery> {
    const url = new URL(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);
    if (url.protocol !== 'https:' || !isPublicRoutableHost(url.hostname))
      throw new BadRequestException('O emissor precisa ser uma URL https pública');
    let doc: Partial<OidcDiscovery>;
    try {
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(String(response.status));
      doc = (await response.json()) as Partial<OidcDiscovery>;
    } catch {
      throw new BadRequestException('Não deu para ler a configuração OIDC do emissor');
    }
    if (!doc.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri)
      throw new BadRequestException('Configuração OIDC do emissor incompleta');
    return doc as OidcDiscovery;
  }

  /** Erros do plugin viram a resposta HTTP dele (400, 403, 409...), com a mensagem. */
  private async call<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof APIError) {
        throw new HttpException(error.body?.message ?? error.message, error.statusCode);
      }
      throw error;
    }
  }
}
