import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { PushService } from './push.service';

const KEY = 'AQID'; // bytes 1, 2, 3

describe('avisos no aparelho (ADR 0037)', () => {
  const subscription = (bytes: number[]) =>
    ({
      endpoint: 'https://fcm.googleapis.com/x',
      options: { applicationServerKey: new Uint8Array(bytes).buffer },
      unsubscribe: vi.fn(async () => true),
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/x',
        keys: { p256dh: 'p', auth: 'a' },
      }),
    }) as unknown as PushSubscription;
  const calls: string[] = [];

  function setup(current: PushSubscription | null, { enabled = true, user = 'ana' } = {}) {
    const push = {
      isEnabled: enabled,
      subscription: new BehaviorSubject(current),
      requestSubscription: vi.fn(async () => subscription([1, 2, 3])),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SwPush, useValue: push },
        { provide: AuthService, useValue: { user: () => ({ id: user }) } },
      ],
    });
    return { push, service: TestBed.inject(PushService) };
  }

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'granted' });
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      return init?.method === 'GET'
        ? new Response(JSON.stringify({ publicKey: KEY }))
        : new Response(null, { status: 204 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('liga, renova ao abrir e desliga', async () => {
    const current = subscription([1, 2, 3]);
    const { push, service } = setup(current);
    expect(await service.enable()).toBe(true);
    expect(service.state()).toBe('on');
    await service.sync();
    expect(push.requestSubscription).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['GET', 'PUT', 'GET', 'PUT']);
    await service.disable();
    expect(current.unsubscribe).toHaveBeenCalled();
    expect(service.state()).toBe('off');
    expect(calls.at(-1)).toBe('DELETE');
  });

  it('chave nova do server refaz a inscrição', async () => {
    localStorage.setItem('tramaki.push', 'ana');
    const old = subscription([9, 9, 9]);
    const { push, service } = setup(old);
    await service.sync();
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(push.requestSubscription).toHaveBeenCalledWith({ serverPublicKey: KEY });
  });

  it('outra conta no mesmo navegador não herda os avisos', async () => {
    localStorage.setItem('tramaki.push', 'ana');
    const { service } = setup(subscription([1, 2, 3]), { user: 'bia' });
    await service.sync();
    expect(service.state()).toBe('off');
    expect(calls).toEqual([]);
  });

  it('diz por que não dá para ligar', async () => {
    const { service } = setup(null, { enabled: false });
    await service.sync();
    expect(service.state()).toBe('unsupported');
    vi.stubGlobal('isSecureContext', false);
    await service.sync();
    expect(service.state()).toBe('insecure');
    expect(calls).toEqual([]);
  });
});
