import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
} from 'node:crypto';

/** Chave do server para os serviços de push (VAPID, RFC 8292): curva P-256 em base64url. */
export interface VapidKey {
  x: string;
  y: string;
  d: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** O serviço de push guarda o aviso por um dia se o aparelho estiver desligado. */
const TTL_SECONDS = 24 * 3600;
const RECORD_SIZE = 4096;

export function createVapidKey(): VapidKey {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  return { x: x!, y: y!, d: d! };
}

/** O contato precisa ser https: sem ele (localhost, rede local) vai o endereço do projeto. */
export function pushSubject(publicUrl: string): string {
  return publicUrl.startsWith('https://') ? publicUrl : 'https://github.com/shyland-dev/tramaki';
}

/** Chave pública no formato que o navegador pede (`applicationServerKey`). */
export function vapidPublicKey({ x, y }: VapidKey): string {
  return Buffer.concat([
    Buffer.from([4]),
    Buffer.from(x, 'base64url'),
    Buffer.from(y, 'base64url'),
  ]).toString('base64url');
}

/** `Authorization` do pedido: JWT ES256 para a origem do serviço de push, válido por 12 horas. */
export function vapidAuthorization(
  key: VapidKey,
  endpoint: string,
  subject: string,
  now = Date.now(),
): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: subject,
  };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: createPrivateKey({ key: { kty: 'EC', crv: 'P-256', ...key }, format: 'jwk' }),
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${vapidPublicKey(key)}`;
}

/**
 * Cifra o aviso para o navegador (RFC 8291, `aes128gcm`): o serviço de push entrega sem conseguir ler.
 * `fixed` existe só para o teste com o exemplo da RFC. Chave inválida do navegador lança erro.
 */
export function encryptPush(
  plain: Buffer,
  { p256dh, auth }: Pick<PushTarget, 'p256dh' | 'auth'>,
  fixed?: { salt: Buffer; privateKey: Buffer },
): Buffer {
  const receiver = Buffer.from(p256dh, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const sender = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const hkdf = (key: Buffer, from: Buffer, info: Buffer, length: number) =>
    Buffer.from(hkdfSync('sha256', key, from, info, length));
  const shared = hkdf(
    ecdh.computeSecret(receiver),
    Buffer.from(auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]),
    32,
  );
  const contentKey = hkdf(shared, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(shared, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
  // 0x02 marca o último (e único) registro.
  const body = Buffer.concat([
    cipher.update(plain),
    cipher.update(Buffer.from([2])),
    cipher.final(),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([
    salt,
    size,
    Buffer.from([sender.length]),
    sender,
    body,
    cipher.getAuthTag(),
  ]);
}

/** Pedido pronto para o serviço de push do aparelho. */
export function pushRequest(
  target: PushTarget,
  payload: unknown,
  key: VapidKey,
  subject: string,
): RequestInit {
  return {
    method: 'POST',
    headers: {
      Authorization: vapidAuthorization(key, target.endpoint, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(TTL_SECONDS),
      Urgency: 'high',
    },
    body: new Uint8Array(encryptPush(Buffer.from(JSON.stringify(payload)), target)),
    // O endereço já passou pela lista de serviços conhecidos: não segue para outro lugar.
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  };
}
