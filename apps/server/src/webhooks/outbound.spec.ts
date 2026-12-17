import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlockedAddressError, isPublicAddress, postOutbound } from './outbound.js';

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])('libera %s', (ip) =>
    expect(isPublicAddress(ip)).toBe(true),
  );
  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.17.0.1',
    '192.168.0.10',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    'fc00::1',
    'fe80::1',
    'localhost',
    '',
  ])('bloqueia %s', (ip) => expect(isPublicAddress(ip)).toBe(false));
});

describe('postOutbound', () => {
  let server: Server;
  let port: number;
  let hits = 0;
  beforeAll(async () => {
    server = createServer((request, response) => {
      hits++;
      response.writeHead(request.url === '/redirect' ? 302 : 204, { location: '/outro' }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  it('não chega à rede interna por IP, nome, número ou http', async () => {
    for (const url of [
      `http://127.0.0.1:${port}/`,
      `https://127.0.0.1:${port}/`,
      `https://2130706433:${port}/`,
      `https://0x7f.1:${port}/`,
      `https://[::1]:${port}/`,
      `https://[::ffff:127.0.0.1]:${port}/`,
      `https://localhost:${port}/`,
    ])
      await expect(postOutbound(url, '{}', {}, { allowPrivate: false }), url).rejects.toThrow(
        BlockedAddressError,
      );
    expect(hits).toBe(0);
  });

  it('com a rede interna liberada, envia e não segue redirecionamento', async () => {
    const post = (path: string) =>
      postOutbound(`http://127.0.0.1:${port}${path}`, '{}', {}, { allowPrivate: true });
    expect(await post('/')).toBe(204);
    expect(await post('/redirect')).toBe(302);
    expect(hits).toBe(2);
  });
});
