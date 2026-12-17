import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, schema, type Db } from '@tramaki/db';
import type { ConnectedApp } from '@tramaki/shared';
import { isBlocked } from '../admin/instance.js';
import { DB } from '../db/db.token.js';

/**
 * Apps (agentes de IA) que a pessoa autorizou. O consentimento é a fonte da verdade: revogar
 * apaga o consentimento e os tokens do app, e o /mcp recusa token sem consentimento vigente.
 */
@Injectable()
export class ConnectedAppsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(userId: string): Promise<ConnectedApp[]> {
    const rows = await this.db
      .select({
        clientId: schema.oauthConsent.clientId,
        name: schema.oauthClient.name,
        uri: schema.oauthClient.uri,
        scopes: schema.oauthConsent.scopes,
        createdAt: schema.oauthConsent.createdAt,
      })
      .from(schema.oauthConsent)
      .innerJoin(schema.oauthClient, eq(schema.oauthClient.clientId, schema.oauthConsent.clientId))
      .where(eq(schema.oauthConsent.userId, userId))
      .orderBy(desc(schema.oauthConsent.createdAt));
    return rows.map((row) => ({
      clientId: row.clientId,
      name: row.name || hostOf(row.clientId) || row.clientId,
      uri: row.uri,
      scopes: row.scopes,
      connectedAt: (row.createdAt ?? new Date(0)).toISOString(),
    }));
  }

  /** O app vale para esta pessoa: consentimento vigente e conta não bloqueada (ADR 0030). */
  async isConnected(userId: string, clientId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.oauthConsent.id })
      .from(schema.oauthConsent)
      .where(byApp(schema.oauthConsent, userId, clientId))
      .limit(1);
    return Boolean(row) && !(await isBlocked(this.db, userId));
  }

  /** Desconecta o app: o próximo pedido dele ao /mcp recebe 401 e o refresh token deixa de valer. */
  async revoke(userId: string, clientId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(schema.oauthConsent)
        .where(byApp(schema.oauthConsent, userId, clientId))
        .returning({ id: schema.oauthConsent.id });
      if (removed.length === 0) throw new NotFoundException('App não conectado.');
      await tx
        .delete(schema.oauthAccessToken)
        .where(byApp(schema.oauthAccessToken, userId, clientId));
      await tx
        .delete(schema.oauthRefreshToken)
        .where(byApp(schema.oauthRefreshToken, userId, clientId));
    });
  }
}

type ByApp =
  typeof schema.oauthConsent | typeof schema.oauthAccessToken | typeof schema.oauthRefreshToken;

function byApp(table: ByApp, userId: string, clientId: string) {
  return and(eq(table.userId, userId), eq(table.clientId, clientId));
}

export function hostOf(clientId: string): string | null {
  try {
    return new URL(clientId).host;
  } catch {
    return null;
  }
}
