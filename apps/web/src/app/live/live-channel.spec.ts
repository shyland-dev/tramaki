import { HIDDEN_MS, openLiveChannel, READY_MS, resetLiveChannel, RETRY_MS } from './live-channel';

class FakeSource extends EventTarget {
  static readonly CLOSED = 2;
  static all: FakeSource[] = [];
  readyState = 1;
  constructor(readonly url: string) {
    super();
    FakeSource.all.push(this);
  }
  close() {
    this.readyState = 2;
  }
  emit(type: string, data = '1') {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
}

describe('openLiveChannel', () => {
  const onChange = vi.fn();
  const onResync = vi.fn();
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  let close: () => void;

  const json = (body: unknown) => new Response(JSON.stringify(body));
  /** Consulta que fica esperando, como no server sem novidades. */
  const hang = () => new Promise<Response>(() => undefined);
  const open = () =>
    (close = openLiveChannel({ url: '/api/x/events', event: 'change', onChange, onResync }));
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const urls = () => fetchMock.mock.calls.map(([url]) => url);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeSource);
    vi.stubGlobal('fetch', fetchMock);
    vi.resetAllMocks();
    FakeSource.all = [];
    resetLiveChannel();
  });
  afterEach(() => {
    close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('com o SSE funcionando, só usa o SSE', async () => {
    open();
    FakeSource.all[0]!.emit('ready');
    FakeSource.all[0]!.emit('change', 'members');
    await vi.advanceTimersByTimeAsync(READY_MS * 2);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('members');
    expect(onResync).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('proxy que segura o SSE: troca para a consulta longa, e os próximos canais já começam nela', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ seq: 10, changes: [], resync: false }))
      .mockResolvedValueOnce(json({ seq: 12, changes: ['members', 'pages'], resync: false }))
      .mockImplementation(hang);
    open();
    await vi.advanceTimersByTimeAsync(READY_MS);
    expect(FakeSource.all[0]!.readyState).toBe(FakeSource.CLOSED);
    expect(onResync).toHaveBeenCalledOnce();
    expect(onChange.mock.calls).toEqual([['members'], ['pages']]);
    expect(urls()).toEqual([
      '/api/x/events/poll',
      '/api/x/events/poll?since=10',
      '/api/x/events/poll?since=12',
    ]);

    close();
    open();
    expect(FakeSource.all).toHaveLength(1);
    expect(urls()).toHaveLength(4);
  });

  it('erro do server (ex.: deploy): insiste, volta para o SSE e recarrega o que perdeu', async () => {
    open();
    const [first] = FakeSource.all;
    first!.emit('ready');
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(json({ seq: 1, changes: [], resync: false }));
    first!.close();
    first!.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(FakeSource.all).toHaveLength(2);
    FakeSource.all[1]!.emit('ready');
    expect(onResync).toHaveBeenCalledOnce();
  });

  it('sem acesso, desiste', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    open();
    await vi.advanceTimersByTimeAsync(READY_MS + 10 * RETRY_MS);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('aba escondida solta a conexão; ao voltar, reconecta e recarrega', async () => {
    open();
    FakeSource.all[0]!.emit('ready');
    setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    expect(FakeSource.all).toHaveLength(1);

    setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_MS + READY_MS);
    expect(FakeSource.all[0]!.readyState).toBe(FakeSource.CLOSED);
    expect(fetchMock).not.toHaveBeenCalled();

    setHidden(false);
    expect(FakeSource.all).toHaveLength(2);
    FakeSource.all[1]!.emit('ready');
    expect(onResync).toHaveBeenCalledOnce();
  });

  it('aba aberta em segundo plano só conecta quando fica visível', () => {
    setHidden(true);
    open();
    expect(FakeSource.all).toHaveLength(0);
    setHidden(false);
    expect(FakeSource.all).toHaveLength(1);
  });

  it('na consulta longa, a aba escondida cancela a consulta', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ seq: 10, changes: [], resync: false }))
      .mockImplementation(hang);
    open();
    await vi.advanceTimersByTimeAsync(READY_MS);
    setHidden(true);
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    expect(fetchMock.mock.lastCall![1].signal!.aborted).toBe(true);
    setHidden(false);
    expect(urls().at(-1)).toBe('/api/x/events/poll');
  });
});
