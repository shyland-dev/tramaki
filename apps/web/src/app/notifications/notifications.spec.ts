import { TestBed } from '@angular/core/testing';
import type { AppNotification, NotificationList } from '@tramaki/shared';
import { en } from '../i18n/en';
import { ptBr } from '../i18n/pt-br';
import { WorkspaceService } from '../workspaces/workspace.service';
import { notificationIcon, notificationLink, notificationText } from './notification-view';
import { NotificationsService } from './notifications.service';

const base = { workspaceName: 'Docs', workspaceSlug: 'docs', actorName: 'Ana' };

const invitation = (state: AppNotification['state']): AppNotification => ({
  id: 'n1',
  type: 'workspace.invitation',
  workspaceId: 'w1',
  data: { ...base, invitationId: 'i1', role: 'editor' },
  read: false,
  createdAt: '2026-12-15T12:00:00Z',
  state,
});

const mention: AppNotification = {
  id: 'n2',
  type: 'page.mention',
  workspaceId: 'w1',
  data: { ...base, pageId: 'p1', pageTitle: 'Guia' },
  read: true,
  createdAt: '2026-12-15T12:00:00Z',
};

describe('notification-view', () => {
  it('monta a frase no idioma, com o papel traduzido', () => {
    expect(notificationText(invitation('pending'), ptBr, 'pt-BR')).toBe(
      'Ana convidou você para o workspace Docs como Editor.',
    );
    expect(notificationText(mention, en, 'en')).toBe('Ana mentioned you in "Guia".');
  });

  it('convite só tem link depois de aceito; menção abre a página', () => {
    expect(notificationLink(invitation('pending'))).toBeNull();
    expect(notificationLink(invitation('accepted'))).toEqual(['/w', 'docs']);
    expect(notificationLink(mention)).toEqual(['/w', 'docs', 'p', 'p1']);
    expect(notificationIcon(mention)).toBe('at');
  });
});

describe('NotificationsService', () => {
  const list: NotificationList = { items: [invitation('pending'), mention], unread: 1 };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(list)),
  );
  const accept = vi.fn(async () => ({ data: true as const }));

  function setup() {
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({
      providers: [{ provide: WorkspaceService, useValue: { accept, reject: accept } }],
    });
    return TestBed.inject(NotificationsService);
  }

  beforeEach(() => {
    fetchMock.mockClear();
    accept.mockClear();
  });

  it('carrega a lista e marca tudo como lido', async () => {
    const service = setup();
    await service.load();
    expect(service.unread()).toBe(1);
    expect(service.items()).toHaveLength(2);

    await service.markAllRead();
    expect(service.unread()).toBe(0);
    expect(service.items()?.every((item) => item.read)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/me/notifications/read',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('marca uma como lida e volta para não lida', async () => {
    const service = setup();
    await service.load();
    await service.setRead(service.items()![0]!, true);
    expect(service.unread()).toBe(0);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/me/notifications/read',
      expect.objectContaining({ body: JSON.stringify({ ids: ['n1'], read: true }) }),
    );
    await service.setRead(service.items()![0]!, false);
    expect(service.unread()).toBe(1);
    expect(service.items()![0]!.read).toBe(false);
  });

  it('o filtro pede ao server só as não lidas', async () => {
    const service = setup();
    await service.filter(true);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/me/notifications?unread=true');
  });

  it('aceitar usa o convite do aviso e recarrega', async () => {
    const service = setup();
    const result = await service.answer(invitation('pending'), true);
    expect(result.data).toBe(true);
    expect(accept).toHaveBeenCalledWith('i1');
    expect(fetchMock).toHaveBeenCalledWith('/api/me/notifications');
  });
});
