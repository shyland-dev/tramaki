import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context';
import { mcp } from '@better-auth/mcp';
import { sso } from '@better-auth/sso';
import { schema, type Db } from '@tramaki/db';
import { MCP_PATH, MCP_SCOPES, workspaceSlugSchema } from '@tramaki/shared';
import { APIError, betterAuth } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { jwt } from 'better-auth/plugins';
import { organization } from 'better-auth/plugins/organization';
import { adminConfig, adminSource, isBlocked, isGrantedAdmin } from '../admin/instance.js';
import { hasPendingInvitation, readSettings } from '../admin/instance-settings.js';
import { recordAudit, type Actor } from '../audit/audit.js';
import type { Env } from '../config.js';
import type { Mailer } from '../mail/mailer.js';
import {
  notifyPendingInvitations,
  notifyWorkspaceInvitation,
  publishUserNotice,
  touchNotifications,
} from '../notifications/notifications.js';
import { leaveSpaces } from '../pages/space-invitations.service.js';
import { brandNameOf } from '../branding/branding.service.js';
import { joinByVerifiedDomain, SSO_ROLES } from './sso-provisioning.js';
import { workspaceAc, workspaceRoles } from './workspace-roles.js';

// Providers sociais só entram quando o id e o segredo estão no ambiente.
function socialProviders(env: Env) {
  return {
    ...(env.GITHUB_CLIENT_ID &&
      env.GITHUB_CLIENT_SECRET && {
        github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
      }),
    ...(env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_SECRET && {
        google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
      }),
    ...(env.MICROSOFT_CLIENT_ID &&
      env.MICROSOFT_CLIENT_SECRET && {
        microsoft: {
          clientId: env.MICROSOFT_CLIENT_ID,
          clientSecret: env.MICROSOFT_CLIENT_SECRET,
          tenantId: env.MICROSOFT_TENANT_ID ?? 'common',
        },
      }),
  };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * URL do recurso MCP (`PUBLIC_URL` + `/mcp`), ou `undefined` quando o MCP fica desligado.
 * O OAuth 2.1 exige HTTPS; HTTP só vale em localhost (dev). Um self-host em HTTP puro na LAN
 * roda sem MCP até ganhar HTTPS (ex.: compose.caddy.yaml).
 */
export function mcpResource(env: Pick<Env, 'PUBLIC_URL'>): string | undefined {
  const url = new URL(MCP_PATH, env.PUBLIC_URL);
  const secure = url.protocol === 'https:' || LOOPBACK_HOSTS.has(url.hostname);
  return secure ? url.href : undefined;
}

/**
 * Plugins do OAuth 2.1 para clientes MCP (ADR 0012): o Tramaki é o authorization server e
 * os agentes se identificam por CIMD (o client_id é a URL de um documento de metadados).
 * Registro dinâmico (DCR) fica desligado. Login e consentimento são páginas do web.
 */
function mcpPlugins(resource: string) {
  return [
    // As chaves assinam só os access tokens do OAuth: a sessão do web continua por cookie,
    // sem gerar um JWT a cada getSession.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource,
      loginPage: '/login',
      consentPage: '/consent',
      // Todo token age em nome de uma pessoa: sem client_credentials (M2M).
      grantTypes: ['authorization_code', 'refresh_token'],
      scopes: ['openid', 'profile', 'email', 'offline_access', ...Object.keys(MCP_SCOPES)],
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
  ];
}

/** Prefixo do registro TXT da verificação de domínio: `_tramaki-sso-<providerId>.<domínio>`. */
export const SSO_DNS_PREFIX = 'tramaki-sso';

/**
 * SSO por workspace (ADR 0026): provedores OIDC/SAML ligados a um workspace, que só valem depois
 * que o domínio do email é verificado por DNS. A entrada no workspace é nossa (joinByVerifiedDomain),
 * com os papéis do Tramaki; a do plugin só conhece member/admin.
 */
function ssoPlugin() {
  return sso({
    domainVerification: { enabled: true, tokenPrefix: SSO_DNS_PREFIX },
    organizationProvisioning: { disabled: true },
    fields: { organizationId: 'workspaceId' },
    schema: {
      ssoProvider: {
        additionalFields: {
          defaultRole: {
            type: [...SSO_ROLES],
            required: false,
            defaultValue: 'viewer',
            fieldName: 'defaultRole',
          },
        },
      },
    },
  });
}

/** Callbacks de login: depois deles, a pessoa pode entrar num workspace pelo domínio. */
const SOCIAL_CALLBACK = /^\/callback\//;
const SSO_CALLBACK = /^\/sso\/(callback|saml2\/sp\/acs)\//;

/** Quem fez a requisição atual do Better Auth (os hooks da organização não recebem a sessão). */
function currentActor(fallback?: { id: string; name: string }): Actor {
  const user = tryGetCurrentAuthEndpointContext()?.context.session?.user ?? fallback;
  return user
    ? { type: 'user', id: user.id, name: user.name }
    : { type: 'system', id: null, name: 'Sistema' };
}

export function createAuth(env: Env, db: Db, mailer: Mailer | undefined) {
  // Membros, convites e o próprio workspace passam pelo plugin organization: a auditoria fica nos hooks.
  const audit = (
    input: Omit<Parameters<typeof recordAudit>[1], 'actor'>,
    fallback?: { id: string; name: string },
  ) => recordAudit(db, { ...input, actor: currentActor(fallback) });

  const resource = mcpResource(env);
  const admins = adminConfig(env, Boolean(mailer));

  return betterAuth({
    appName: 'Tramaki',
    baseURL: env.PUBLIC_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.PUBLIC_URL],
    // Atrás de proxies (Caddy → nginx do web), o IP do cliente é o último do X-Forwarded-For que não é proxy.
    ...(env.TRUSTED_PROXIES.length > 0 && {
      advanced: { ipAddress: { trustedProxies: env.TRUSTED_PROXIES } },
    }),
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
      // Sem SMTP não há como confirmar o email (ADR 0004).
      requireEmailVerification: Boolean(mailer),
      ...(mailer && {
        sendResetPassword: async ({ user, url }) => {
          await mailer.send({
            to: user.email,
            subject: `${await brandNameOf(db)}: redefinir senha`,
            text: `Para criar uma senha nova, abra: ${url}\n\nSe você não pediu, ignore este email.`,
          });
        },
      }),
    },
    ...(mailer && {
      emailVerification: {
        sendOnSignUp: true,
        // Conta criada antes de o email ser ligado: o link de confirmação vai quando ela tenta entrar.
        sendOnSignIn: true,
        autoSignInAfterVerification: true,
        // Convites para este email viram notificação quando ele é confirmado (ADR 0028).
        afterEmailVerification: async (user) => {
          await notifyPendingInvitations(db, { ...user, emailVerified: true });
        },
        sendVerificationEmail: async ({ user, url }) => {
          await mailer.send({
            to: user.email,
            subject: `${await brandNameOf(db)}: confirme seu email`,
            text: `Para confirmar seu email, abra: ${url}`,
          });
        },
      },
    }),
    socialProviders: socialProviders(env),
    databaseHooks: {
      user: {
        create: {
          // Cadastro só por convite (ADR 0030): vale para email e senha, GitHub, Google e Microsoft.
          // Quem entra pelo SSO de um workspace já foi liberado pelo admin dele.
          before: async (user, ctx) => {
            if ((await readSettings(db)).signup === 'open') return;
            if (ctx && SSO_CALLBACK.test(ctx.path)) return;
            if (admins.emails.has(user.email.toLowerCase())) return;
            if (await hasPendingInvitation(db, user.email)) return;
            throw new APIError('FORBIDDEN', {
              message: 'Cadastro só por convite',
              code: 'SIGNUP_INVITE_ONLY',
            });
          },
          // Conta criada já com o email confirmado (Google, GitHub, SSO): convites viram notificação.
          after: async (user) => {
            await notifyPendingInvitations(db, user);
          },
        },
      },
      session: {
        create: {
          // Conta bloqueada no /admin não abre sessão, seja qual for a forma de entrar (ADR 0030).
          before: async (session) => {
            if (await isBlocked(db, session.userId))
              throw new APIError('FORBIDDEN', {
                message: 'Conta bloqueada',
                code: 'ACCOUNT_BLOCKED',
              });
          },
        },
      },
    },
    hooks: {
      // Provedor de SSO sempre pertence a um workspace: nada de provedor pessoal.
      before: createAuthMiddleware(async (ctx) => {
        if (!env.SSO_ENABLED && (ctx.path.startsWith('/sso/') || ctx.path === '/sign-in/sso'))
          throw new APIError('NOT_FOUND', { message: 'SSO desligado neste servidor' });
        if (
          ctx.path === '/sso/register' &&
          !(ctx.body as { organizationId?: string })?.organizationId
        )
          throw new APIError('BAD_REQUEST', {
            message: 'O provedor de SSO precisa de um workspace',
            code: 'SSO_WORKSPACE_REQUIRED',
          });
      }),
      after: createAuthMiddleware(async (ctx) => {
        const user = ctx.context.newSession?.user;
        if (!env.SSO_ENABLED || !user) return;
        // ctx.path é o padrão da rota (/sso/callback/:providerId): o id vem dos params.
        const viaProvider = SSO_CALLBACK.test(ctx.path)
          ? (ctx.params as { providerId?: string } | undefined)?.providerId
          : undefined;
        if (viaProvider) await joinByVerifiedDomain(db, user, viaProvider);
        else if (SOCIAL_CALLBACK.test(ctx.path)) await joinByVerifiedDomain(db, user);
      }),
    },
    plugins: [
      // Workspaces = organizations do Better Auth (ADR 0003), com tabelas e colunas renomeadas.
      organization({
        ac: workspaceAc,
        roles: workspaceRoles,
        creatorRole: 'owner',
        // Regra da instalação (ADR 0030): todos ou só os admins globais criam workspaces.
        allowUserToCreateOrganization: async (user) => {
          if ((await readSettings(db)).workspaceCreation === 'everyone') return true;
          const account = { email: user.email, emailVerified: user.emailVerified };
          return adminSource(admins, account, await isGrantedAdmin(db, user.id)) !== null;
        },
        schema: {
          organization: { modelName: 'workspace' },
          member: { fields: { organizationId: 'workspaceId' } },
          invitation: { fields: { organizationId: 'workspaceId' } },
          session: { fields: { activeOrganizationId: 'activeWorkspaceId' } },
        },
        organizationHooks: {
          beforeCreateOrganization: async ({ organization: data }) => {
            if (!workspaceSlugSchema.safeParse(data.slug).success) {
              throw new APIError('BAD_REQUEST', {
                message: 'Slug inválido',
                code: 'INVALID_WORKSPACE_SLUG',
              });
            }
          },
          beforeUpdateOrganization: async ({ organization: data }) => {
            if (data.slug !== undefined && !workspaceSlugSchema.safeParse(data.slug).success) {
              throw new APIError('BAD_REQUEST', {
                message: 'Slug inválido',
                code: 'INVALID_WORKSPACE_SLUG',
              });
            }
          },
          // Owner só existe pela criação do workspace (ASSIGNABLE_ROLES).
          beforeCreateInvitation: async ({ invitation }) => {
            if (invitation.role === 'owner') {
              throw new APIError('FORBIDDEN', {
                message: 'Convite como owner não é permitido',
                code: 'OWNER_NOT_ASSIGNABLE',
              });
            }
          },
          beforeUpdateMemberRole: async ({ newRole }) => {
            if (newRole === 'owner') {
              throw new APIError('FORBIDDEN', {
                message: 'Não é possível tornar alguém owner',
                code: 'OWNER_NOT_ASSIGNABLE',
              });
            }
          },
          afterCreateOrganization: async ({ organization: created, user }) => {
            await audit(
              {
                workspaceId: created.id,
                action: 'workspace.created',
                target: { type: 'workspace', id: created.id, label: created.name },
              },
              user,
            );
          },
          afterUpdateOrganization: async ({ organization: updated }) => {
            if (!updated) return;
            await audit({
              workspaceId: updated.id,
              action: 'workspace.updated',
              target: { type: 'workspace', id: updated.id, label: updated.name },
            });
          },
          afterCreateInvitation: async ({ invitation }) => {
            await audit({
              workspaceId: invitation.organizationId,
              action: 'invitation.created',
              target: { type: 'invitation', id: invitation.id, label: invitation.email },
              data: { role: invitation.role },
            });
            await notifyWorkspaceInvitation(db, invitation.id, Boolean(mailer));
          },
          afterCancelInvitation: async ({ invitation }) => {
            await audit({
              workspaceId: invitation.organizationId,
              action: 'invitation.canceled',
              target: { type: 'invitation', id: invitation.id, label: invitation.email },
            });
            await touchNotifications(db, invitation.id);
          },
          afterRejectInvitation: async ({ invitation, user }) => {
            await audit(
              {
                workspaceId: invitation.organizationId,
                action: 'invitation.rejected',
                target: { type: 'invitation', id: invitation.id, label: invitation.email },
              },
              user,
            );
            await touchNotifications(db, invitation.id);
          },
          afterAcceptInvitation: async ({ invitation, member, user }) => {
            await audit(
              {
                workspaceId: invitation.organizationId,
                action: 'member.joined',
                target: { type: 'member', id: member.id, label: user.name },
                data: { role: member.role, email: user.email },
              },
              user,
            );
            await touchNotifications(db, invitation.id);
          },
          afterUpdateMemberRole: async ({ member, previousRole, user }) => {
            await audit({
              workspaceId: member.organizationId,
              action: 'member.role_changed',
              target: { type: 'member', id: member.id, label: user.name },
              data: { from: previousRole, to: member.role },
            });
            publishUserNotice(user.id);
          },
          afterRemoveMember: async ({ member, user }) => {
            await leaveSpaces(db, member.organizationId, user.id);
            // Sair do workspace também passa por aqui: o ator é o próprio membro.
            const actor = currentActor();
            await recordAudit(db, {
              workspaceId: member.organizationId,
              actor,
              action: actor.id === user.id ? 'member.left' : 'member.removed',
              target: { type: 'member', id: member.id, label: user.name },
              data: { role: member.role },
            });
            // A lista de workspaces da pessoa mudou.
            publishUserNotice(user.id);
          },
        },
        // Sem SMTP o convite não é enviado: o admin copia o link na tela de membros (ADR 0004).
        ...(mailer && {
          sendInvitationEmail: async ({ id, email, inviter, organization: workspace }) => {
            await mailer.send({
              to: email,
              subject: `${await brandNameOf(db)}: convite para ${workspace.name}`,
              text: `${inviter.user.name} convidou você para o workspace ${workspace.name}.\n\nPara aceitar, abra: ${env.PUBLIC_URL}/invite/${id}`,
            });
          },
        }),
      }),
      ...(resource ? mcpPlugins(resource) : []),
      // Sempre carregado (tipos de auth.api); com SSO_ENABLED=false o hook `before` fecha as rotas.
      ssoPlugin(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
