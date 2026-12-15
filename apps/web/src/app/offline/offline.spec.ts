import { TestBed } from '@angular/core/testing';
import { WikiService, offlineError } from '../workspaces/wiki.service';
import { OFFLINE_BACKEND, memoryBackend } from './offline-db';
import { OFFLINE_MAX_AGE_MS, OfflineStore, offlineKeys } from './offline-store';
import { OfflineSync } from './offline-sync';

const ana = { id: 'u1', name: 'Ana', email: 'ana@example.com' };
const bia = { id: 'u2', name: 'Bia', email: 'bia@example.com' };

describe('Publicado offline (ADR 0021)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [{ provide: OFFLINE_BACKEND, useFactory: memoryBackend }],
    }),
  );
  afterEach(() => vi.unstubAllGlobals());

  const offlineFetch = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    );

  describe('OfflineStore', () => {
    it('sem sessão salva não guarda nada', async () => {
      const store = TestBed.inject(OfflineStore);
      await store.save('workspaces', [{ id: 'w1' }]);
      expect(await store.load('workspaces')).toBeUndefined();
    });

    it('vale por 30 dias desde a última confirmação; depois apaga tudo', async () => {
      const store = TestBed.inject(OfflineStore);
      await store.rememberUser(ana, 1000);
      await store.save('workspaces', [{ id: 'w1' }]);
      expect(await store.savedUser(1000 + OFFLINE_MAX_AGE_MS)).toEqual(ana);
      expect(await store.savedUser(1001 + OFFLINE_MAX_AGE_MS)).toBeNull();
      expect(await store.load('workspaces')).toBeUndefined();
    });

    it('outra pessoa no aparelho apaga o salvo da anterior', async () => {
      const store = TestBed.inject(OfflineStore);
      await store.rememberUser(ana);
      await store.save('workspaces', [{ id: 'w1' }]);
      await store.rememberUser(ana);
      expect(await store.load('workspaces')).toEqual([{ id: 'w1' }]);
      await store.rememberUser(bia);
      expect(await store.load('workspaces')).toBeUndefined();
      expect(await store.savedUser()).toEqual(bia);
    });
  });

  describe('WikiService', () => {
    it('sem rede devolve o Publicado salvo; erro do server não', async () => {
      const store = TestBed.inject(OfflineStore);
      const wiki = TestBed.inject(WikiService);
      await store.rememberUser(ana);
      const view = { page: { id: 'p1' }, revision: { number: 2 } };
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify(view))),
      );
      expect((await wiki.production('w1', 'p1')).data).toEqual(view);

      offlineFetch();
      expect((await wiki.production('w1', 'p1')).data).toEqual(view);
      expect((await wiki.production('w1', 'p2')).error).toBe(offlineError());

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 403 })),
      );
      const denied = await wiki.production('w1', 'p1');
      expect(denied.error !== undefined && denied.status).toBe(403);
    });

    it('sem sessão salva, sem rede é só o erro de conexão', async () => {
      const store = TestBed.inject(OfflineStore);
      const wiki = TestBed.inject(WikiService);
      await store.rememberUser(ana);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify([]))),
      );
      await wiki.publishedPages('w1');
      await store.clear();
      offlineFetch();
      expect((await wiki.publishedPages('w1')).error).toBe(offlineError());
    });
  });

  describe('OfflineSync', () => {
    it('baixa só o que mudou e apaga o que saiu do Publicado', async () => {
      const store = TestBed.inject(OfflineStore);
      await store.rememberUser(ana);
      await store.save(offlineKeys.page('w1', 'p1'), { revision: { number: 3 } });
      await store.save(offlineKeys.page('w1', 'old'), { revision: { number: 1 } });
      const published = [
        { pageId: 'p1', revisionNumber: 3 },
        { pageId: 'p2', revisionNumber: 1 },
      ];
      const urls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          urls.push(url);
          if (url.endsWith('/production')) {
            const body = url.includes('/pages/')
              ? { page: { id: 'p2' }, revision: { number: 1 } }
              : published;
            return new Response(JSON.stringify(body));
          }
          return new Response(JSON.stringify([]));
        }),
      );

      await TestBed.inject(OfflineSync).sync('w1');

      expect(urls).toEqual([
        '/api/workspaces/w1/production',
        '/api/workspaces/w1/pages',
        '/api/workspaces/w1/pages/p2/production',
      ]);
      expect(await store.keys(offlineKeys.pagePrefix('w1'))).toEqual(
        expect.arrayContaining([offlineKeys.page('w1', 'p1'), offlineKeys.page('w1', 'p2')]),
      );
      expect(await store.load(offlineKeys.page('w1', 'old'))).toBeUndefined();
    });
  });
});
