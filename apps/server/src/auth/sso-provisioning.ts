import { randomUUID } from 'node:crypto';
import { and, eq, gt, schema, type Db } from '@tramaki/db';
import { recordAudit } from '../audit/audit.js';

/** Papéis que o SSO pode dar a quem entra pelo domínio (admin e dono só por decisão de alguém). */
export const SSO_ROLES = ['viewer', 'editor', 'reviewer'] as const;
export type SsoRole = (typeof SSO_ROLES)[number];

export const isSsoRole = (value: unknown): value is SsoRole => SSO_ROLES.includes(value as SsoRole);

/**
 * Entrada automática no workspace (ADR 0026): quem faz login com um email de um domínio verificado
 * por um workspace vira membro dele com o papel padrão do provedor. Quem já é membro ou tem convite
 * pendente fica como está (o convite decide o papel). Idempotente.
 *
 * O email vale quando:
 * - o login foi pelo próprio provedor de SSO (`viaProvider`) e o domínio dele é o do email: o
 *   provedor do domínio verificado responde pela pessoa. Provedor de outro domínio não conta;
 * - ou, nos outros logins (GitHub, Google...), o email está confirmado.
 */
export async function joinByVerifiedDomain(
  db: Db,
  person: { id: string; name: string; email: string; emailVerified: boolean },
  viaProvider?: string,
): Promise<string[]> {
  if (!viaProvider && !person.emailVerified) return [];
  const domain = person.email.split('@')[1]?.toLowerCase();
  if (!domain) return [];
  const { ssoProvider, member, invitation } = schema;
  const providers = await db
    .select({ workspaceId: ssoProvider.workspaceId, defaultRole: ssoProvider.defaultRole })
    .from(ssoProvider)
    .where(
      and(
        eq(ssoProvider.domain, domain),
        eq(ssoProvider.domainVerified, true),
        viaProvider ? eq(ssoProvider.providerId, viaProvider) : undefined,
      ),
    );

  const joined: string[] = [];
  for (const provider of providers) {
    const [existing] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.workspaceId, provider.workspaceId), eq(member.userId, person.id)))
      .limit(1);
    if (existing) continue;
    const [pending] = await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(
        and(
          eq(invitation.workspaceId, provider.workspaceId),
          eq(invitation.email, person.email.toLowerCase()),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (pending) continue;
    const role: SsoRole = isSsoRole(provider.defaultRole) ? provider.defaultRole : 'viewer';
    const id = randomUUID();
    const inserted = await db
      .insert(member)
      .values({ id, workspaceId: provider.workspaceId, userId: person.id, role })
      .onConflictDoNothing()
      .returning({ id: member.id });
    if (!inserted.length) continue;
    await recordAudit(db, {
      workspaceId: provider.workspaceId,
      actor: { type: 'user', id: person.id, name: person.name },
      action: 'member.joined',
      target: { type: 'member', id, label: person.name },
      data: { role, email: person.email, via: 'sso' },
    });
    joined.push(provider.workspaceId);
  }
  return joined;
}
