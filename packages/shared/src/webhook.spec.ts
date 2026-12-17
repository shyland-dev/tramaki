import { describe, expect, it } from 'vitest';
import { isWebhookUrl, webhookCreateSchema } from './webhook.ts';

describe('isWebhookUrl', () => {
  it.each([
    ['slack', 'https://hooks.slack.com/services/T0/B0/x'],
    ['discord', 'https://discord.com/api/webhooks/1/x'],
    ['teams', 'https://acme.webhook.office.com/webhookb2/x'],
    ['teams', 'https://prod-01.westus.logic.azure.com:443/workflows/x'],
    ['custom', 'https://exemplo.com:8443/aviso'],
    ['custom', 'http://n8n.local/aviso'],
  ] as const)('aceita %s em %s', (kind, url) => expect(isWebhookUrl(kind, url)).toBe(true));

  it.each([
    ['slack', 'https://discord.com/api/webhooks/1/x'],
    ['slack', 'http://hooks.slack.com/services/x'],
    ['slack', 'https://hooks.slack.com.exemplo.com/x'],
    ['discord', 'https://exemplo.com/discord.com'],
    ['teams', 'https://webhook.office.com.exemplo.com/x'],
    ['custom', 'https://ana:senha@exemplo.com'],
    ['custom', 'file:///etc/passwd'],
    ['custom', 'exemplo.com'],
  ] as const)('recusa %s em %s', (kind, url) => expect(isWebhookUrl(kind, url)).toBe(false));

  it('tira eventos repetidos e exige pelo menos um', () => {
    const base = { kind: 'custom', url: 'https://exemplo.com', name: 'Avisos' };
    const events = ['page.published', 'page.published'];
    expect(webhookCreateSchema.parse({ ...base, events }).events).toEqual(['page.published']);
    expect(webhookCreateSchema.safeParse({ ...base, events: [] }).success).toBe(false);
  });
});
