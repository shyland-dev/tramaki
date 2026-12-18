import { createHmac } from 'node:crypto';
import {
  DEFAULT_BRAND_NAME,
  type Locale,
  type WebhookEvent,
  type WebhookKind,
} from '@tramaki/shared';

export interface WebhookMessage {
  event: WebhookEvent | 'test';
  at: Date;
  workspace: { id: string; name: string };
  url: string;
  /** Ausentes no teste. */
  by?: string;
  space?: { id: string; name: string };
  page?: { id: string; title: string };
  revision?: number;
}

/** Frase do aviso, sem formatação. */
export function webhookText(message: WebhookMessage, locale: Locale): string {
  const { event, by, page, space, revision, workspace } = message;
  const where = `“${page?.title}” (${space?.name})`;
  if (locale === 'en') {
    if (event === 'test') return `Test: notices from ${workspace.name} will arrive here.`;
    return event === 'page.published'
      ? `${by} published revision #${revision} of ${where}`
      : `${by} asked to publish revision #${revision} of ${where}`;
  }
  if (event === 'test') return `Teste: os avisos de ${workspace.name} vão chegar aqui.`;
  return event === 'page.published'
    ? `${by} publicou a revisão #${revision} de ${where}`
    : `${by} pediu para publicar a revisão #${revision} de ${where}`;
}

const OPEN: Record<Locale, (brand: string) => string> = {
  'pt-BR': (brand) => `Abrir no ${brand}`,
  en: (brand) => `Open in ${brand}`,
};

/** Corpo no formato de cada serviço. Nome e título são de quem escreve: nunca viram menção nem link. */
export function webhookBody(
  kind: WebhookKind,
  message: WebhookMessage,
  locale: Locale,
  brand = DEFAULT_BRAND_NAME,
): unknown {
  const text = webhookText(message, locale);
  const open = OPEN[locale](brand);
  switch (kind) {
    case 'slack': {
      const escape = (value: string) =>
        value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      return { text: `${escape(text)}\n<${message.url}|${escape(open)}>`, unfurl_links: false };
    }
    case 'discord':
      return {
        embeds: [{ title: text.replace(/[\\*_~`|[\]]/g, '\\$&').slice(0, 256), url: message.url }],
        allowed_mentions: { parse: [] },
      };
    case 'teams':
      return {
        type: 'message',
        attachments: [
          {
            contentType: 'application/vnd.microsoft.card.adaptive',
            content: {
              $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
              type: 'AdaptiveCard',
              version: '1.4',
              // RichTextBlock, e não TextBlock: este interpreta Markdown.
              body: [{ type: 'RichTextBlock', inlines: [{ type: 'TextRun', text }] }],
              actions: [{ type: 'Action.OpenUrl', title: open, url: message.url }],
            },
          },
        ],
      };
    case 'custom': {
      const { event, at, workspace, url, by, space, page, revision } = message;
      return {
        type: event,
        timestamp: at.toISOString(),
        data: { text, url, workspace, space, page, revision, by },
      };
    }
  }
}

/** Assinatura do padrão Standard Webhooks: HMAC-SHA256 de `id.timestamp.corpo`. */
export function signatureHeaders(
  secret: string,
  id: string,
  body: string,
  now = new Date(),
): Record<string, string> {
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return {
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${signature}`,
  };
}
