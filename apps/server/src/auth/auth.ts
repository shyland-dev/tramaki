import { schema, type Db } from '@tramaki/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { Env } from '../config.js';
import type { Mailer } from '../mail/mailer.js';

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

export function createAuth(env: Env, db: Db, mailer: Mailer | undefined) {
  return betterAuth({
    appName: 'Tramaki',
    baseURL: env.PUBLIC_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.PUBLIC_URL],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
      // Sem SMTP não há como confirmar o email (ADR 0004).
      requireEmailVerification: Boolean(mailer),
      ...(mailer && {
        sendResetPassword: async ({ user, url }) => {
          await mailer.send({
            to: user.email,
            subject: 'Tramaki: redefinir senha',
            text: `Para criar uma senha nova, abra: ${url}\n\nSe você não pediu, ignore este email.`,
          });
        },
      }),
    },
    ...(mailer && {
      emailVerification: {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) => {
          await mailer.send({
            to: user.email,
            subject: 'Tramaki: confirme seu email',
            text: `Para confirmar seu email, abra: ${url}`,
          });
        },
      },
    }),
    socialProviders: socialProviders(env),
  });
}

export type Auth = ReturnType<typeof createAuth>;
