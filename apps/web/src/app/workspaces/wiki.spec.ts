import { TestBed } from '@angular/core/testing';
import { GENERIC_ERROR } from '../auth/auth-errors';
import { OFFLINE_ERROR, WikiService } from './wiki.service';

describe('WikiService', () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (status: number, body?: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status })),
    );

  it('cria página com POST no space certo', async () => {
    respond(201, { id: 'p1', title: 'Início' });
    const service = TestBed.inject(WikiService);
    const result = await service.createPage('w1', 's1', { title: 'Início', parentId: null });
    expect(result.data).toEqual({ id: 'p1', title: 'Início' });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('/api/workspaces/w1/spaces/s1/pages');
    expect(init?.method).toBe('POST');
  });

  it('mostra a mensagem do server em 409 e a genérica em 500', async () => {
    const service = TestBed.inject(WikiService);
    respond(409, { message: 'Já existe uma página com esse slug neste space.' });
    expect((await service.createPage('w1', 's1', { title: 'X' })).error).toBe(
      'Já existe uma página com esse slug neste space.',
    );
    respond(400, { message: ['Informe o título.'] });
    expect((await service.createPage('w1', 's1', { title: '' })).error).toBe('Informe o título.');
    respond(500, { message: 'detalhe interno' });
    expect((await service.listSpaces('w1')).error).toBe(GENERIC_ERROR);
  });

  it('explica 403, 404 e falta de rede em linguagem simples', async () => {
    const service = TestBed.inject(WikiService);
    respond(403, { message: 'Forbidden' });
    expect((await service.listSpaces('w1')).error).toContain('não tem permissão');
    respond(404, { message: 'Not Found' });
    expect((await service.listSpaces('w1')).error).toContain('Não encontramos');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    );
    expect((await service.listSpaces('w1')).error).toBe(OFFLINE_ERROR);
  });

  it('exclusão (204) devolve sucesso sem corpo', async () => {
    respond(204);
    expect(await TestBed.inject(WikiService).deletePage('w1', 'p1')).toEqual({ data: null });
  });

  it('salva revisão com a base e devolve o status 409 no conflito', async () => {
    const service = TestBed.inject(WikiService);
    const content = { type: 'doc' as const, content: [{ type: 'paragraph' }] };
    respond(201, { id: 'r2', number: 2 });
    expect(
      (await service.saveRevision('w1', 'p1', { content, baseRevisionId: 'r1' })).data,
    ).toEqual({ id: 'r2', number: 2 });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('/api/workspaces/w1/pages/p1/revisions');
    expect(JSON.parse(String(init?.body))).toEqual({ content, baseRevisionId: 'r1' });

    respond(409, { message: 'Outra pessoa salvou esta página enquanto você editava.' });
    const conflict = await service.saveRevision('w1', 'p1', { content, baseRevisionId: 'r1' });
    expect(conflict).toEqual({
      error: 'Outra pessoa salvou esta página enquanto você editava.',
      status: 409,
    });
  });
});
