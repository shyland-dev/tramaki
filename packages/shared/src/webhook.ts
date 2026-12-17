import { z } from 'zod';
import { LOCALES, type Locale } from './locale.ts';

/** Para onde o aviso vai (ADR 0042). `custom` recebe JSON assinado; os outros, a mensagem pronta. */
export const WEBHOOK_KINDS = ['slack', 'discord', 'teams', 'custom'] as const;
export type WebhookKind = (typeof WEBHOOK_KINDS)[number];

export const WEBHOOK_EVENTS = ['page.published', 'publication.requested'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const MAX_WEBHOOKS = 20;

/** Hosts de cada serviço: um endereço colado no tipo errado é recusado na hora. */
const HOSTS: Record<Exclude<WebhookKind, 'custom'>, RegExp> = {
  slack: /^hooks\.slack(?:-gov)?\.com$/,
  discord: /^(?:(?:canary|ptb)\.)?discord(?:app)?\.com$/,
  teams: /\.(?:webhook\.office\.com|logic\.azure\.com|api\.powerplatform\.com)$/,
};

/** `http` só passa no tipo `custom`; quem decide se ele vale é o server (rede interna). */
export function isWebhookUrl(kind: WebhookKind, value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.username || url.password) return false;
  if (kind === 'custom') return url.protocol === 'https:' || url.protocol === 'http:';
  return url.protocol === 'https:' && !url.port && HOSTS[kind].test(url.hostname);
}

const webhookFields = {
  name: z.string().trim().min(1, 'Dê um nome ao aviso.').max(60),
  events: z
    .array(z.enum(WEBHOOK_EVENTS))
    .min(1, 'Escolha pelo menos um evento.')
    .max(WEBHOOK_EVENTS.length)
    .transform((events) => [...new Set(events)]),
  /** Páginas de spaces restritos também: quem lê o canal vê o título delas. */
  includeRestricted: z.boolean().default(false),
  locale: z.enum(LOCALES).default('pt-BR'),
};
const url = z.string().trim().max(2000);

export const webhookCreateSchema = z
  .object({ kind: z.enum(WEBHOOK_KINDS), url, ...webhookFields })
  .refine((value) => isWebhookUrl(value.kind, value.url), {
    path: ['url'],
    message: 'Este endereço não é de um webhook desse serviço.',
  });
export type WebhookCreate = z.infer<typeof webhookCreateSchema>;

/** Sem `url`, vale o endereço já salvo (ele não volta para a tela). O serviço não muda. */
export const webhookUpdateSchema = z.object({ url: url.optional(), ...webhookFields });
export type WebhookUpdate = z.infer<typeof webhookUpdateSchema>;

export const WEBHOOK_ERROR_CODES = [
  /** O endereço é de uma rede interna. */
  'blocked',
  /** O destino respondeu com erro (`httpStatus`). */
  'rejected',
  'unreachable',
  /** O segredo do server mudou: o endereço salvo não abre mais. */
  'unreadable',
] as const;
export type WebhookErrorCode = (typeof WEBHOOK_ERROR_CODES)[number];

export interface WebhookView {
  id: string;
  kind: WebhookKind;
  name: string;
  /** Só o host: o endereço completo é um segredo. */
  host: string;
  events: WebhookEvent[];
  includeRestricted: boolean;
  locale: Locale;
  /** Última entrega. */
  lastAt: string | null;
  error: WebhookErrorCode | null;
  httpStatus: number | null;
  /** Avisos esperando uma nova tentativa. */
  pending: number;
}

export interface WebhookList {
  webhooks: WebhookView[];
  /** Só na criação de um `custom`: a chave da assinatura aparece uma vez. */
  secret?: string;
}
