import type { AdminList } from '@tramaki/shared';
import type { Result } from '../workspaces/workspace.service';
import { PagedList } from './paged-list';

type Item = { id: string };
const page = (ids: string[], total: number): Result<AdminList<Item>> => ({
  data: { items: ids.map((id) => ({ id })), total },
});

describe('PagedList', () => {
  it('carrega mais sem repetir quem mudou de página', async () => {
    const list = new PagedList<Item>(async (_q, offset) =>
      offset === 0 ? page(['a', 'b'], 4) : page(['b', 'c', 'd'], 4),
    );
    await list.load();
    expect(list.hasMore()).toBe(true);
    await list.load(true);
    expect(list.items()?.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(list.hasMore()).toBe(false);
  });

  it('a resposta atrasada de uma busca antiga não vale', async () => {
    const pending: ((result: Result<AdminList<Item>>) => void)[] = [];
    const list = new PagedList<Item>(() => new Promise((resolve) => pending.push(resolve)));
    const first = list.load();
    const second = list.load();
    pending[1]!(page(['nova'], 1));
    pending[0]!(page(['velha'], 1));
    await Promise.all([first, second]);
    expect(list.items()).toEqual([{ id: 'nova' }]);
    expect(list.loading()).toBe(false);
  });

  it('erro mantém o que já estava na tela', async () => {
    let fail = false;
    const list = new PagedList<Item>(async () => (fail ? { error: 'caiu' } : page(['a'], 1)));
    await list.load();
    fail = true;
    await list.load();
    expect(list.error()).toBe('caiu');
    expect(list.items()).toEqual([{ id: 'a' }]);
  });
});
