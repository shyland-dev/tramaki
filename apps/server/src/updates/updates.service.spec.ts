import { describe, expect, it, vi } from 'vitest';
import { UpdatesService } from './updates.service.js';

function service(version: string, response: () => Promise<Response>, check = true) {
  const updates = new UpdatesService({ version, check });
  const fetcher = vi.fn(response);
  updates.fetcher = fetcher as unknown as typeof fetch;
  return { updates, fetcher };
}

const release = (tag: string) =>
  Promise.resolve(
    Response.json({
      tag_name: tag,
      html_url: `https://github.com/shyland-dev/tramaki/releases/tag/${tag}`,
      published_at: '2026-12-20T00:00:00Z',
    }),
  );

describe('UpdatesService', () => {
  it('avisa quando a última release é mais nova, e guarda a resposta', async () => {
    const { updates, fetcher } = service('0.1.0-rc.1-12-gabc1234', () => release('v0.1.0'));
    const info = await updates.info();
    expect(info).toEqual({
      current: '0.1.0-rc.1-12-gabc1234',
      latest: {
        version: '0.1.0',
        url: 'https://github.com/shyland-dev/tramaki/releases/tag/v0.1.0',
        publishedAt: '2026-12-20T00:00:00Z',
      },
    });
    await updates.info();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('não avisa na mesma versão, sem release estável (404) ou com erro de rede', async () => {
    expect((await service('0.1.0', () => release('v0.1.0')).updates.info()).latest).toBeNull();
    const missing = service('0.1.0', () => Promise.resolve(new Response('', { status: 404 })));
    expect((await missing.updates.info()).latest).toBeNull();
    const offline = service('0.1.0', () => Promise.reject(new Error('sem rede')));
    expect((await offline.updates.info()).latest).toBeNull();
  });

  it('desligado ou num build sem versão, nem pergunta ao GitHub', async () => {
    const off = service('0.1.0', () => release('v9.0.0'), false);
    expect(await off.updates.info()).toEqual({ current: '0.1.0', latest: null });
    const dev = service('dev', () => release('v9.0.0'));
    expect((await dev.updates.info()).latest).toBeNull();
    expect(off.fetcher).not.toHaveBeenCalled();
    expect(dev.fetcher).not.toHaveBeenCalled();
  });
});
