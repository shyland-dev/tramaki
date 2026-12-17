import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const TIMEOUT_MS = 10_000;

const PRIVATE_V4 = new BlockList();
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
]) {
  const [network, prefix] = range.split('/');
  PRIVATE_V4.addSubnet(network!, Number(prefix), 'ipv4');
}
/** Só o espaço global do IPv6, menos documentação e túneis que carregam um IPv4 dentro. */
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
const TUNNEL_V6 = new BlockList();
TUNNEL_V6.addSubnet('2001::', 23, 'ipv6');
TUNNEL_V6.addSubnet('2001:db8::', 32, 'ipv6');
TUNNEL_V6.addSubnet('2002::', 16, 'ipv6');
TUNNEL_V6.addSubnet('3fff::', 20, 'ipv6');

/** Endereço da internet, e não da rede do server (SSRF). Na dúvida, não. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !PRIVATE_V4.check(address, 'ipv4');
  if (isIP(address) === 6)
    return GLOBAL_V6.check(address, 'ipv6') && !TUNNEL_V6.check(address, 'ipv6');
  return false;
}

/** O endereço é da rede interna, ou não é https. */
export class BlockedAddressError extends Error {}

/**
 * Confere o IP na hora de conectar, e conecta nele mesmo: um DNS que responde um IP público na conferência
 * e um interno na conexão não passa.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, []);
    const allowed = found.filter(({ address }) => isPublicAddress(address));
    const [first] = allowed;
    if (!first) return callback(new BlockedAddressError(hostname), []);
    if (options.all) callback(null, allowed);
    else callback(null, first.address, first.family);
  });
};

/**
 * POST para um endereço escolhido por um admin de workspace. Não segue redirecionamento, não lê a
 * resposta e devolve só o status. `allowPrivate` (do dono da instalação) libera a rede interna e http.
 */
export function postOutbound(
  target: string,
  body: string,
  headers: Record<string, string>,
  { allowPrivate }: { allowPrivate: boolean },
): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = new URL(target);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // Com IP no endereço não há consulta de DNS, então a conferência é aqui.
    const blocked = url.protocol !== 'https:' || (isIP(host) !== 0 && !isPublicAddress(host));
    if (!allowPrivate && blocked) throw new BlockedAddressError(host);
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = send(
      url,
      {
        method: 'POST',
        // Sem reaproveitar conexão: cada envio confere o IP de novo.
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(!allowPrivate && { lookup: publicLookup }),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
          'User-Agent': 'Tramaki-Webhook',
          ...headers,
        },
      },
      (response) => {
        response.destroy();
        resolve(response.statusCode ?? 0);
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}
