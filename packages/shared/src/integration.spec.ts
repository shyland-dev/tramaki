import { describe, expect, it } from 'vitest';
import { parseIntegrationUrl } from './integration.ts';

describe('parseIntegrationUrl', () => {
  it('reconhece issues e PRs do GitHub e devolve a URL canônica', () => {
    expect(parseIntegrationUrl('https://github.com/shyland-dev/tramaki/issues/12')).toMatchObject({
      provider: 'github',
      kind: 'issue',
      owner: 'shyland-dev',
      repo: 'tramaki',
      number: 12,
      ref: 'shyland-dev/tramaki#12',
    });
    expect(parseIntegrationUrl('  https://github.com/a/b.js/pull/7/?tab=files#diff ')?.url).toBe(
      'https://github.com/a/b.js/pull/7',
    );
  });

  it('ignora o que não é issue nem PR do GitHub', () => {
    for (const value of [
      'https://github.com/a/b',
      'https://github.com/a/b/pull/7/files',
      'http://github.com/a/b/issues/1',
      'https://github.com.evil.com/a/b/issues/1',
      'https://gitlab.com/a/b/issues/1',
      'veja https://github.com/a/b/issues/1',
    ]) {
      expect(parseIntegrationUrl(value), value).toBeNull();
    }
  });
});
