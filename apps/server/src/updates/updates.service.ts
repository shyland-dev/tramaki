import { Inject, Injectable, Logger } from '@nestjs/common';
import { isNewerVersion, type UpdateInfo } from '@tramaki/shared';
import { UPDATE_CONFIG, type UpdateConfig } from './updates.token.js';

const RELEASES_URL = 'https://api.github.com/repos/shyland-dev/tramaki/releases/latest';
const CACHE_MS = 12 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

/**
 * Aviso de release nova (issue #112): a cada 12 h, no máximo, pergunta ao GitHub qual é a última
 * release estável do Tramaki e compara com a versão instalada. Sem rede, com `UPDATE_CHECK=false`
 * ou num build sem versão (`dev`), simplesmente não avisa.
 */
@Injectable()
export class UpdatesService {
  private readonly logger = new Logger('Updates');
  private cached: { value: UpdateInfo['latest']; until: number } | null = null;
  private pending: Promise<UpdateInfo['latest']> | null = null;

  /** Trocável nos testes. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);

  constructor(@Inject(UPDATE_CONFIG) private readonly config: UpdateConfig) {}

  async info(): Promise<UpdateInfo> {
    const current = this.config.version;
    if (!this.config.check || current === 'dev') return { current, latest: null };
    if (this.cached && this.cached.until > Date.now())
      return { current, latest: this.cached.value };
    this.pending ??= this.fetchLatest().finally(() => (this.pending = null));
    return { current, latest: await this.pending };
  }

  private async fetchLatest(): Promise<UpdateInfo['latest']> {
    try {
      const response = await this.fetcher(RELEASES_URL, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tramaki-update-check' },
        signal: AbortSignal.timeout(5000),
      });
      // 404: ainda não há release estável (só pré-releases).
      if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
      const release = (await response.json()) as {
        tag_name?: string;
        html_url?: string;
        published_at?: string;
      };
      const version = (release.tag_name ?? '').replace(/^v/, '');
      const latest =
        version && isNewerVersion(version, this.config.version)
          ? { version, url: release.html_url ?? '', publishedAt: release.published_at ?? '' }
          : null;
      this.cached = { value: latest, until: Date.now() + CACHE_MS };
      return latest;
    } catch (error) {
      this.logger.warn(`não deu para conferir a última release: ${(error as Error).message}`);
      this.cached = { value: null, until: Date.now() + RETRY_MS };
      return null;
    }
  }
}
