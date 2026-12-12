// Build da landing: injeta a URL canônica do site, faz preload da fonte e gera sitemap.xml e robots.txt.
// A URL vem de SITE_URL (padrão https://tramaki.com), sem barra no fim.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGES } from './pages.mjs';

const siteUrl = (process.env.SITE_URL ?? 'https://tramaki.com').replace(/\/+$/, '');
if (!/^https?:\/\/[^\s"'<>]+$/.test(siteUrl)) {
  console.error(`SITE_URL inválida: ${siteUrl}`);
  process.exit(1);
}

const result = spawnSync('ng', ['build', '--define', `SITE_URL=${JSON.stringify(siteUrl)}`], {
  stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);

const outDir = join(import.meta.dirname, '..', 'dist', 'landing', 'browser');
const today = new Date().toISOString().slice(0, 10);
const url = (path) => `${siteUrl}${path}`;

// A fonte da lib usa font-display: swap; sem preload ela chega tarde e desloca o hero (CLS).
const fonts = readdirSync(join(outDir, 'media')).filter((f) => f.endsWith('.woff2'));
const preload = fonts
  .map((f) => `<link rel="preload" href="/media/${f}" as="font" type="font/woff2" crossorigin>`)
  .join('');
for (const page of PAGES) {
  const file = join(outDir, page.path, 'index.html');
  writeFileSync(file, readFileSync(file, 'utf8').replace('</head>', `${preload}</head>`));
}

// Cada página lista as versões nos outros idiomas (hreflang), como pede o Google.
const alternates = PAGES.map(
  (p) => `    <xhtml:link rel="alternate" hreflang="${p.lang}" href="${url(p.path)}"/>`,
)
  .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${url('/')}"/>`)
  .join('\n');

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${PAGES.map((p) => `  <url>\n    <loc>${url(p.path)}</loc>\n    <lastmod>${today}</lastmod>\n${alternates}\n  </url>`).join('\n')}
</urlset>
`;

const robots = `User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap.xml
`;

writeFileSync(join(outDir, 'sitemap.xml'), sitemap);
writeFileSync(join(outDir, 'robots.txt'), robots);
console.log(`sitemap.xml e robots.txt gerados para ${siteUrl}`);
