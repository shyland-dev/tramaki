// URL canônica do site, injetada no build por `--define SITE_URL=...` (scripts/build.mjs).
declare const SITE_URL: string | undefined;

export const SITE_URL_VALUE: string =
  typeof SITE_URL === 'string' ? SITE_URL : 'https://tramaki.com';

/** URL absoluta de um caminho do site (ex.: `/en` vira `https://tramaki.com/en`). */
export function absoluteUrl(path: string): string {
  return path === '/' ? `${SITE_URL_VALUE}/` : `${SITE_URL_VALUE}${path}`;
}
