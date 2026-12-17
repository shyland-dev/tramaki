import { describe, expect, it } from 'vitest';
import {
  signatureHeaders,
  webhookBody,
  webhookText,
  type WebhookMessage,
} from './webhook-message.js';

const message: WebhookMessage = {
  event: 'page.published',
  at: new Date('2026-12-17T12:00:00Z'),
  workspace: { id: 'w1', name: 'Acme' },
  url: 'https://wiki.test/w/acme/p/p1/prod',
  by: 'Ana',
  space: { id: 's1', name: 'Guia' },
  page: { id: 'p1', title: '<!channel> @everyone [x](http://mal.test)' },
  revision: 3,
};

describe('mensagens dos avisos externos', () => {
  it('escreve nos dois idiomas', () => {
    const page = { id: 'p1', title: 'Deploy' };
    expect(webhookText({ ...message, page }, 'pt-BR')).toBe(
      'Ana publicou a revisão #3 de “Deploy” (Guia)',
    );
    expect(webhookText({ ...message, page, event: 'publication.requested' }, 'en')).toBe(
      'Ana asked to publish revision #3 of “Deploy” (Guia)',
    );
  });

  it('título com menção ou link não age no canal', () => {
    const slack = webhookBody('slack', message, 'pt-BR') as { text: string };
    expect(slack.text).toContain('&lt;!channel&gt;');
    expect(slack.text).not.toContain('<!channel>');
    const discord = webhookBody('discord', message, 'pt-BR') as Record<string, unknown>;
    expect(discord['allowed_mentions']).toEqual({ parse: [] });
    expect(JSON.stringify(discord['embeds'])).not.toContain('[x](');
    expect(JSON.stringify(webhookBody('teams', message, 'pt-BR'))).not.toContain('"TextBlock"');
  });

  it('o JSON do tipo próprio tem tudo o que o aviso diz', () => {
    expect(webhookBody('custom', message, 'en')).toMatchObject({
      type: 'page.published',
      timestamp: '2026-12-17T12:00:00.000Z',
      data: { url: message.url, page: { id: 'p1' }, revision: 3, by: 'Ana' },
    });
  });

  it('assina como no exemplo da especificação Standard Webhooks', () => {
    const headers = signatureHeaders(
      'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
      'msg_p5jXN8AQM9LWM0D4loKWxJek',
      '{"test": 2432232314}',
      new Date(1614265330 * 1000),
    );
    expect(headers['webhook-signature']).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });
});
