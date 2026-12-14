import { createHmac, timingSafeEqual } from 'node:crypto';

/** Validade do `state` da instalação: tempo de sobra para escolher os repositórios. */
export const STATE_TTL_MS = 15 * 60_000;

export interface InstallState {
  workspaceId: string;
  userId: string;
}

const key = (secret: string) => createHmac('sha256', secret).update('integration-state').digest();
const sign = (secret: string, data: string) =>
  createHmac('sha256', key(secret)).update(data).digest('base64url');

/** `state` assinado (HMAC) que leva o workspace e quem pediu até a volta do GitHub. */
export function signState(secret: string, state: InstallState, now = Date.now()): string {
  const data = Buffer.from(JSON.stringify({ ...state, exp: now + STATE_TTL_MS })).toString(
    'base64url',
  );
  return `${data}.${sign(secret, data)}`;
}

/** Lê o `state`: null se foi adulterado; `expired` diz se passou do prazo. */
export function readState(
  secret: string,
  value: string,
  now = Date.now(),
): (InstallState & { expired: boolean }) | null {
  const [data, signature] = value.split('.');
  if (!data || !signature) return null;
  const expected = Buffer.from(sign(secret, data));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  const parsed = JSON.parse(Buffer.from(data, 'base64url').toString()) as InstallState & {
    exp: number;
  };
  return { workspaceId: parsed.workspaceId, userId: parsed.userId, expired: parsed.exp < now };
}
