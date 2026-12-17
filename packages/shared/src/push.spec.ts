import { describe, expect, it } from 'vitest';
import { isPushService, pushText } from './push.ts';

describe('push (ADR 0037)', () => {
  it('só aceita os serviços dos navegadores', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-by3p.notify.windows.com/w/?token=abc',
    ])
      expect(isPushService(ok)).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.com/x',
      'https://evilpush.apple.com.br/x',
      'https://127.0.0.1/x',
      'nada',
    ])
      expect(isPushService(bad)).toBe(false);
  });

  it('o aviso não leva o título da página', () => {
    const data = {
      workspaceName: 'Docs',
      workspaceSlug: 'docs',
      actorName: 'Ana',
      pageId: 'p1',
      pageTitle: 'Demissões',
    };
    expect(pushText({ type: 'page.mention', data }, 'pt-BR')).toEqual({
      title: 'Docs',
      body: 'Ana mencionou você numa página',
    });
    expect(pushText({ type: 'page.mention', data }, 'en').body).toBe('Ana mentioned you in a page');
  });
});
