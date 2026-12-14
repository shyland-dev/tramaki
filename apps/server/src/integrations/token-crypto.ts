import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Criptografia dos refresh tokens das integrações OAuth (ADR 0019). A chave é derivada (HKDF) do
 * segredo do server, sem variável nova: trocar o `BETTER_AUTH_SECRET` exige reconectar o Jira.
 */
export function tokenKey(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, '', 'tramaki-integration-token', 32));
}

/** AES-256-GCM: `iv.tag.cifrado`, cada parte em base64url. */
export function sealToken(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url')).join('.');
}

/** null se o valor foi adulterado ou cifrado com outra chave. */
export function openToken(key: Buffer, sealed: string): string | null {
  const [iv, tag, data] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
