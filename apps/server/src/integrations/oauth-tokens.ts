import type { IntegrationProvider } from '@tramaki/shared';
import type { IntegrationsService } from './integrations.service.js';
import { OAuthRevokedError, type OAuthIntegration } from './oauth.js';
import { openToken, sealToken } from './token-crypto.js';

/**
 * Access tokens dos provedores OAuth, por workspace: ficam na memória até perto de vencer. Um
 * refresh por vez por workspace, porque o refresh token gira e dois em paralelo invalidariam um ao
 * outro. O refresh token novo é gravado (criptografado) no lugar do antigo.
 */
export class OAuthTokens {
  private readonly cache = new Map<string, { token: string; expiresAt: number }>();
  private readonly pending = new Map<string, Promise<string | null>>();

  constructor(
    private readonly integrations: IntegrationsService,
    private readonly key: Buffer,
  ) {}

  /** Access token do workspace, ou null se não há conexão ou o provedor revogou o acesso. */
  async get(
    workspaceId: string,
    provider: IntegrationProvider,
    client: OAuthIntegration,
  ): Promise<string | null> {
    const id = `${workspaceId}|${provider}`;
    const cached = this.cache.get(id);
    if (cached && cached.expiresAt - Date.now() > 60_000) return cached.token;
    let running = this.pending.get(id);
    if (!running) {
      running = this.refresh(workspaceId, provider, client, id).finally(() =>
        this.pending.delete(id),
      );
      this.pending.set(id, running);
    }
    return running;
  }

  forget(workspaceId: string): void {
    for (const id of this.cache.keys()) {
      if (id.startsWith(`${workspaceId}|`)) this.cache.delete(id);
    }
  }

  sealed(refreshToken: string): string {
    return sealToken(this.key, refreshToken);
  }

  private async refresh(
    workspaceId: string,
    provider: IntegrationProvider,
    client: OAuthIntegration,
    id: string,
  ): Promise<string | null> {
    const sealed = await this.integrations.secret(workspaceId, provider);
    const refreshToken = sealed ? openToken(this.key, sealed) : null;
    if (!refreshToken) return null;
    try {
      const tokens = await client.refresh(refreshToken);
      await this.integrations.updateSecret(workspaceId, provider, this.sealed(tokens.refreshToken));
      this.cache.set(id, {
        token: tokens.accessToken,
        expiresAt: Date.now() + tokens.expiresIn * 1000,
      });
      return tokens.accessToken;
    } catch (error) {
      // Revogado: cartões simples até alguém reconectar. Outras falhas sobem (não vão para o cache).
      if (error instanceof OAuthRevokedError) return null;
      throw error;
    }
  }
}
