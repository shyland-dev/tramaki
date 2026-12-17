// Imagens e anexos das páginas (ADR 0033).

/** Limite de um arquivo. O nginx do web aceita o mesmo (docker/nginx/web.conf). */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_NAME_MAX = 200;

/** POST /api/workspaces/:workspaceId/pages/:pageId/attachments */
export interface AttachmentInfo {
  id: string;
  name: string;
  size: number;
  /** Formato que aparece na página; senão é um arquivo para baixar. */
  image: boolean;
}

const ATTACHMENT_URL =
  /^(?:https?:\/\/[^/\s?#]+)?\/api\/attachments\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

export const attachmentUrl = (id: string): string => `/api/attachments/${id}`;

/** Id do anexo numa URL do Tramaki (com ou sem o endereço do site), ou null. */
export function attachmentIdOf(url: string): string | null {
  return ATTACHMENT_URL.exec(url.trim())?.[1]?.toLowerCase() ?? null;
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** Tamanho legível: 1536 → "1,5 KB" (base 1024). */
export function formatBytes(bytes: number, locale: string): string {
  const unit = Math.min(
    bytes < 1 ? 0 : Math.floor(Math.log(bytes) / Math.log(1024)),
    UNITS.length - 1,
  );
  const value = bytes / 1024 ** unit;
  return `${value.toLocaleString(locale, { maximumFractionDigits: value < 10 ? 1 : 0 })} ${UNITS[unit]}`;
}
