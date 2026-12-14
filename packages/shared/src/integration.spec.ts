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

  it('reconhece issues do Jira Cloud pela chave', () => {
    expect(
      parseIntegrationUrl('https://acme.atlassian.net/browse/APP-12?focusedCommentId=1'),
    ).toEqual({
      provider: 'jira',
      kind: 'issue',
      site: 'acme.atlassian.net',
      key: 'APP-12',
      ref: 'APP-12',
      url: 'https://acme.atlassian.net/browse/APP-12',
    });
  });

  it('reconhece PRs do Bitbucket Cloud, inclusive com a aba aberta', () => {
    expect(
      parseIntegrationUrl('https://bitbucket.org/acme/api/pull-requests/42/diff#chg-x'),
    ).toEqual({
      provider: 'bitbucket',
      kind: 'pull',
      owner: 'acme',
      repo: 'api',
      number: 42,
      ref: 'acme/api#42',
      url: 'https://bitbucket.org/acme/api/pull-requests/42',
    });
  });

  it('ignora o que não casa com os padrões dos provedores', () => {
    for (const value of [
      'https://github.com/a/b',
      'https://github.com/a/b/pull/7/files',
      'http://github.com/a/b/issues/1',
      'https://github.com.evil.com/a/b/issues/1',
      'https://gitlab.com/a/b/issues/1',
      'veja https://github.com/a/b/issues/1',
      'https://acme.atlassian.net/browse/app-1',
      'https://acme.atlassian.net.evil.com/browse/APP-1',
      'https://jira.empresa.com/browse/APP-1',
      'https://bitbucket.org/acme/api/issues/3',
      'https://bitbucket.org.evil.com/acme/api/pull-requests/3',
    ]) {
      expect(parseIntegrationUrl(value), value).toBeNull();
    }
  });
});
