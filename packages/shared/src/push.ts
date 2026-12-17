import { z } from 'zod';
import { LOCALES, type Locale } from './locale.ts';
import type { AppNotification, NotificationType } from './notification.ts';

/**
 * Serviços de push dos navegadores. O endereço vem do navegador da pessoa e o server envia para lá: sem
 * a lista, daria para fazer o server chamar um endereço da rede interna (SSRF).
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
];

export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  return (
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  );
}

/** `PUT /api/me/push`: o que o navegador devolve ao assinar, mais o idioma dos avisos. */
export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(1000)
    .refine(isPushService, 'Este navegador usa um serviço de push desconhecido'),
  keys: z.object({
    /** Chave pública P-256 (65 bytes) e segredo (16 bytes), em base64url. */
    p256dh: z.string().regex(/^[\w-]{87}=?$/),
    auth: z.string().regex(/^[\w-]{22}(==)?$/),
  }),
  locale: z.enum(LOCALES),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushRemoveSchema = z.object({ endpoint: z.string().min(1).max(1000) });

/** `GET /api/me/push`: chave pública do server para assinar. */
export interface PushKey {
  publicKey: string;
}

type Phrase = (actor: string) => string;

const PHRASES: Record<Locale, Record<NotificationType, Phrase>> = {
  'pt-BR': {
    'workspace.invitation': (actor) => `${actor} convidou você para o workspace`,
    'space.invitation': (actor) => `${actor} convidou você para um space`,
    'promotion.requested': (actor) => `${actor} pediu para publicar uma página`,
    'promotion.approved': (actor) => `${actor} aprovou a sua publicação`,
    'promotion.rejected': (actor) => `${actor} recusou a sua publicação`,
    'promotion.mention': (actor) => `${actor} mencionou você numa publicação`,
    'page.mention': (actor) => `${actor} mencionou você numa página`,
    'task.assigned': (actor) => `${actor} passou uma tarefa para você`,
    'page.review_due': () => 'A revisão de uma página venceu',
    'page.published': () => 'Uma página que você segue tem versão nova',
    'comment.mention': (actor) => `${actor} mencionou você num comentário`,
    'comment.reply': (actor) => `${actor} respondeu num comentário`,
  },
  en: {
    'workspace.invitation': (actor) => `${actor} invited you to the workspace`,
    'space.invitation': (actor) => `${actor} invited you to a space`,
    'promotion.requested': (actor) => `${actor} asked to publish a page`,
    'promotion.approved': (actor) => `${actor} approved your publication`,
    'promotion.rejected': (actor) => `${actor} declined your publication`,
    'promotion.mention': (actor) => `${actor} mentioned you in a publication`,
    'page.mention': (actor) => `${actor} mentioned you in a page`,
    'task.assigned': (actor) => `${actor} assigned you a task`,
    'page.review_due': () => 'A page is due for review',
    'page.published': () => 'A page you follow has a new version',
    'comment.mention': (actor) => `${actor} mentioned you in a comment`,
    'comment.reply': (actor) => `${actor} replied to a comment`,
  },
};

/**
 * Aviso que aparece no aparelho, até com a tela bloqueada: o workspace e quem fez. Nomes de página e de
 * space ficam de fora (ADR 0037).
 */
export function pushText(
  { type, data }: Pick<AppNotification, 'type' | 'data'>,
  locale: Locale,
): { title: string; body: string } {
  return { title: data.workspaceName, body: PHRASES[locale][type](data.actorName) };
}
