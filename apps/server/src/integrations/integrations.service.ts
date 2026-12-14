import { Inject, Injectable } from '@nestjs/common';
import { and, eq, schema, type Db } from '@tramaki/db';
import type { IntegrationProvider, IntegrationStatus } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

const { workspaceIntegration, user, workspace } = schema;

/** Ligações do workspace com provedores externos (ADR 0019). */
@Injectable()
export class IntegrationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(
    workspaceId: string,
    available: Record<IntegrationProvider, boolean>,
  ): Promise<IntegrationStatus[]> {
    const rows = await this.db
      .select({
        provider: workspaceIntegration.provider,
        account: workspaceIntegration.account,
        createdAt: workspaceIntegration.createdAt,
        connectedBy: user.name,
      })
      .from(workspaceIntegration)
      .leftJoin(user, eq(user.id, workspaceIntegration.connectedBy))
      .where(eq(workspaceIntegration.workspaceId, workspaceId));
    return (Object.keys(available) as IntegrationProvider[]).map((provider) => {
      const row = rows.find((item) => item.provider === provider);
      return {
        provider,
        available: available[provider],
        connection: row
          ? {
              account: row.account,
              connectedAt: row.createdAt.toISOString(),
              connectedBy: row.connectedBy,
            }
          : null,
      };
    });
  }

  /** Liga (ou troca a ligação de) um provedor no workspace. */
  async connect(input: {
    workspaceId: string;
    provider: IntegrationProvider;
    externalId: string;
    account: string;
    userId: string;
    /** Refresh token já criptografado (provedores OAuth). */
    secret?: string | null;
  }): Promise<void> {
    const values = {
      workspaceId: input.workspaceId,
      provider: input.provider,
      externalId: input.externalId,
      account: input.account,
      secret: input.secret ?? null,
      connectedBy: input.userId,
      createdAt: new Date(),
    };
    await this.db
      .insert(workspaceIntegration)
      .values(values)
      .onConflictDoUpdate({
        target: [workspaceIntegration.workspaceId, workspaceIntegration.provider],
        set: values,
      });
  }

  /** Desliga; devolve false se não havia ligação. */
  async disconnect(workspaceId: string, provider: IntegrationProvider): Promise<boolean> {
    const removed = await this.db
      .delete(workspaceIntegration)
      .where(
        and(
          eq(workspaceIntegration.workspaceId, workspaceId),
          eq(workspaceIntegration.provider, provider),
        ),
      )
      .returning({ workspaceId: workspaceIntegration.workspaceId });
    return removed.length > 0;
  }

  /** Ligação do provedor (id externo e conta), ou null se não está conectado. */
  async connection(
    workspaceId: string,
    provider: IntegrationProvider,
  ): Promise<{ externalId: string; account: string } | null> {
    const [row] = await this.db
      .select({
        externalId: workspaceIntegration.externalId,
        account: workspaceIntegration.account,
      })
      .from(workspaceIntegration)
      .where(this.match(workspaceId, provider));
    return row ?? null;
  }

  /** Refresh token criptografado do provedor OAuth. */
  async secret(workspaceId: string, provider: IntegrationProvider): Promise<string | null> {
    const [row] = await this.db
      .select({ secret: workspaceIntegration.secret })
      .from(workspaceIntegration)
      .where(this.match(workspaceId, provider));
    return row?.secret ?? null;
  }

  async updateSecret(
    workspaceId: string,
    provider: IntegrationProvider,
    secret: string,
  ): Promise<void> {
    await this.db
      .update(workspaceIntegration)
      .set({ secret })
      .where(this.match(workspaceId, provider));
  }

  private match(workspaceId: string, provider: IntegrationProvider) {
    return and(
      eq(workspaceIntegration.workspaceId, workspaceId),
      eq(workspaceIntegration.provider, provider),
    );
  }

  async workspaceSlug(workspaceId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ slug: workspace.slug })
      .from(workspace)
      .where(eq(workspace.id, workspaceId));
    return row?.slug ?? null;
  }
}
