import { deflateSync } from 'node:zlib';
import { schema } from '@tramaki/db';
import { type Branding, DEFAULT_BRANDING, withBrandName } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitMessage } from '../git/git-files.js';
import { createTestApp, hasDatabase, type TestApp, uniqueEmail } from '../testing/test-app.js';
import { webhookBody } from '../webhooks/webhook-message.js';
import { pngSize } from './branding.service.js';

/** PNG de verdade, de uma cor, com o tamanho pedido. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.alloc((width + 1) * height);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(data: Buffer): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

const dataUrl = (data: Buffer, type = 'image/png') =>
  `data:${type};base64,${data.toString('base64')}`;
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>',
);

describe('nome da marca nos textos', () => {
  it('troca só a palavra inteira, e nunca endereço ou cabeçalho', () => {
    expect(withBrandName('Instale o Tramaki agora. Tramaki!', 'Wiki ACME')).toBe(
      'Instale o Wiki ACME agora. Wiki ACME!',
    );
    expect(withBrandName('Tramaki-Webhook e shyland-dev/tramaki', 'X')).toBe(
      'Tramaki-Webhook e shyland-dev/tramaki',
    );
    expect(withBrandName('sem marca: Tramaki', '')).toBe('sem marca: Tramaki');
    // `$&` no nome não vira o texto encontrado.
    expect(withBrandName('Tramaki', 'A$&B')).toBe('A$&B');
  });

  it('avisos e commits usam o nome; o título da página fica como está', () => {
    const message = {
      event: 'page.published' as const,
      at: new Date(0),
      workspace: { id: 'w', name: 'W' },
      url: 'https://wiki.acme.com/w/x',
      by: 'Ana',
      space: { id: 's', name: 'Guia' },
      page: { id: 'p', title: 'Tramaki no time' },
      revision: 2,
    };
    const slack = JSON.stringify(webhookBody('slack', message, 'pt-BR', 'Wiki ACME'));
    expect(slack).toContain('Abrir no Wiki ACME');
    expect(slack).toContain('Tramaki no time');
    expect(gitMessage([], 1, 'Wiki ACME').body).toContain('Enviado pelo Wiki ACME.');
  });

  it('lê o tamanho do PNG', () => {
    expect(pngSize(png(600, 300))).toEqual({ width: 600, height: 300 });
    expect(pngSize(Buffer.from('nada'))).toEqual({ width: 0, height: 0 });
  });
});

describe.skipIf(!hasDatabase)('marca da instalação (integração)', () => {
  let t: TestApp;
  let root: Awaited<ReturnType<TestApp['signUp']>>;
  let person: Awaited<ReturnType<TestApp['signUp']>>;

  const put = (body: unknown, cookie = root.cookie) =>
    t.request('PUT', '/api/admin/branding', { cookie, body });
  const get = async () => (await (await t.request('GET', '/api/branding')).json()) as Branding;

  beforeAll(async () => {
    const email = uniqueEmail('marca');
    t = await createTestApp({ isolated: true, adminEmails: [email] });
    root = await t.signUp('Dona Marca', email);
    person = await t.signUp('Leo Comum', uniqueEmail('comum'));
  }, 60_000);
  afterAll(() => t?.close());

  it('sem marca: nome vazio, sem imagens, e o manifesto de sempre', async () => {
    expect(await get()).toEqual(DEFAULT_BRANDING);
    const manifest = await (await t.request('GET', '/api/branding/manifest.webmanifest')).json();
    expect(manifest).toMatchObject({ name: 'Tramaki', short_name: 'Tramaki' });
    expect((await t.request('GET', '/api/branding/logo')).status).toBe(404);
  });

  it('só o admin da instalação troca a marca', async () => {
    expect((await put({ name: 'Wiki ACME' }, person.cookie)).status).toBe(403);
    expect((await t.request('PUT', '/api/admin/branding', { body: { name: 'X' } })).status).toBe(
      401,
    );
  });

  it('nome, logo e ícone: valem na hora, no manifesto e com cache pela versão', async () => {
    const icon = png(512, 512);
    const saved = await put({
      name: 'Wiki ACME',
      images: { logo: dataUrl(SVG, 'image/png'), icon: dataUrl(icon) },
    });
    expect(saved.status).toBe(200);
    const branding = (await saved.json()) as Branding;
    expect(branding.name).toBe('Wiki ACME');
    expect(branding.images.logo).toMatch(/^[\w-]{16}$/);
    expect(branding.images.logoLight).toBeNull();
    expect(await get()).toEqual(branding);

    // O tipo vem do conteúdo: o SVG mandado como PNG sai como SVG, isolado.
    const logo = await t.request('GET', `/api/branding/logo?v=${branding.images.logo}`);
    expect(logo.headers.get('content-type')).toBe('image/svg+xml');
    expect(logo.headers.get('content-security-policy')).toContain('sandbox');
    expect(logo.headers.get('x-content-type-options')).toBe('nosniff');
    expect(logo.headers.get('cache-control')).toContain('immutable');
    const stale = await t.request('GET', '/api/branding/logo?v=velha');
    expect(stale.headers.get('cache-control')).toBe('public, no-cache');
    const iconResponse = await t.request('GET', `/api/branding/icon?v=${branding.images.icon}`);
    expect(Buffer.from(await iconResponse.arrayBuffer()).equals(icon)).toBe(true);

    const manifest = await (await t.request('GET', '/api/branding/manifest.webmanifest')).json();
    expect(manifest).toMatchObject({
      name: 'Wiki ACME',
      icons: [
        {
          src: `/api/branding/icon?v=${branding.images.icon}`,
          type: 'image/png',
          sizes: '512x512',
        },
      ],
    });

    // Sem `images`: as imagens ficam; null tira.
    await put({ name: 'Wiki ACME 2' });
    expect((await get()).images.icon).toBe(branding.images.icon);
    await put({ name: '', images: { logo: null } });
    expect(await get()).toMatchObject({
      name: '',
      images: { logo: null, icon: branding.images.icon },
    });

    const events = await t.db.select().from(schema.instanceEvent);
    const changes = events.filter((event) => event.action === 'branding.updated');
    expect(changes).toHaveLength(3);
    // A imagem não vai para a auditoria.
    expect(JSON.stringify(changes)).not.toContain(icon.toString('base64').slice(0, 40));
  });

  it('recusa imagem errada sem gravar nada', async () => {
    const before = await get();
    const cases: [unknown, string][] = [
      [{ name: 'X', images: { icon: dataUrl(png(600, 300)) } }, 'quadrado'],
      [{ name: 'X', images: { icon: dataUrl(png(256, 256)) } }, '512'],
      [
        { name: 'X', images: { icon: dataUrl(Buffer.from('GIF89a......'), 'image/gif') } },
        'PNG ou SVG',
      ],
      [{ name: 'X', images: { logo: dataUrl(Buffer.from('texto')) } }, 'PNG, SVG ou WebP'],
      [{ name: 'X', images: { logo: dataUrl(Buffer.alloc(300 * 1024, 1)) } }, '256 KB'],
      [{ name: 'A<b>' }, '< >'],
      [{ name: 'x'.repeat(41) }, ''],
      [{ name: 'X', palette: { scales: { primary: 'verde' } } }, ''],
      [{ name: 'X', palette: { dark: { bg: '#12345' } } }, ''],
      [{ name: 'X', palette: { light: { inexistente: '#123456' } } }, ''],
    ];
    for (const [body, reason] of cases) {
      const response = await put(body);
      expect(response.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(JSON.stringify(await response.json())).toContain(reason);
    }
    expect(await get()).toEqual(before);
  });

  it('paleta: vale no CSS, no manifesto e fica até ser trocada', async () => {
    const palette = { scales: { primary: '#3355FF' }, dark: {}, light: { bg: '#fafafa' } };
    expect((await put({ name: '', palette })).status).toBe(200);
    const branding = await get();
    expect(branding.palette.scales.primary).toBe('#3355ff');
    expect(branding.css).toMatch(/--shy-primary-\d+:#3355ff/);
    expect(branding.css).toContain("[data-theme='light']");
    expect(branding.css).toContain('--shy-color-bg:#fafafa');

    // Sem `palette`: a paleta fica.
    await put({ name: 'Wiki ACME' });
    expect((await get()).palette).toEqual(branding.palette);
    const manifest = await (await t.request('GET', '/api/branding/manifest.webmanifest')).json();
    expect(manifest.theme_color).toBe(branding.themeColor);

    await put({ name: '', palette: { scales: {}, dark: {}, light: {} } });
    expect(await get()).toMatchObject({ css: '', themeColor: DEFAULT_BRANDING.themeColor });
  });
});
