import { Editor } from '@tiptap/core';
import type { IntegrationPreview } from '@tramaki/shared';
import { createEditorExtensions } from '@tramaki/shared/editor';
import { afterEach, describe, expect, it } from 'vitest';
import { saveLocale } from '../i18n/locale';
import { integrationLinkExtension } from './integration-links';

const URL_ISSUE = 'https://github.com/acme/app/issues/3';

function editorWith(preview: (url: string) => Promise<IntegrationPreview | null>) {
  return new Editor({
    element: document.createElement('div'),
    extensions: createEditorExtensions().map((extension) =>
      extension.name === 'integrationLink' ? integrationLinkExtension({ preview }) : extension,
    ),
    content: { type: 'doc', content: [{ type: 'integrationLink', attrs: { url: URL_ISSUE } }] },
  });
}

describe('integrationLinkExtension', () => {
  let editor: Editor | undefined;
  afterEach(() => {
    editor?.destroy();
    localStorage.removeItem('tramaki.locale');
  });

  it('mostra título, estado e autor quando o server responde', async () => {
    editor = editorWith(async () => ({
      provider: 'github',
      kind: 'issue',
      owner: 'acme',
      repo: 'app',
      number: 3,
      ref: 'acme/app#3',
      url: URL_ISSUE,
      available: true,
      title: 'Corrigir login',
      state: 'open',
      person: 'ana',
    }));
    await new Promise((resolve) => setTimeout(resolve));
    const card = editor.view.dom.querySelector<HTMLAnchorElement>('.tramaki-integration-card')!;
    expect(card.href).toBe(URL_ISSUE);
    expect(card.textContent).toContain('Corrigir login');
    expect(card.textContent).toContain('acme/app#3 · ana');
    expect(card.querySelector('.is-open')?.textContent).toBe('Aberta');
  });

  it('em inglês: estado e autor desconhecido no idioma escolhido', async () => {
    saveLocale('en');
    editor = editorWith(async () => ({
      provider: 'github',
      kind: 'pull',
      owner: 'acme',
      repo: 'app',
      number: 4,
      ref: 'acme/app#4',
      url: 'https://github.com/acme/app/pull/4',
      available: true,
      title: 'Fix login',
      state: 'merged',
      person: null,
    }));
    await new Promise((resolve) => setTimeout(resolve));
    const card = editor.view.dom.querySelector<HTMLAnchorElement>('.tramaki-integration-card')!;
    expect(card.textContent).toContain('acme/app#4 · unknown author');
    expect(card.querySelector('.is-merged')?.textContent).toBe('Merged');
  });

  it('Jira: status do site e responsável', async () => {
    editor = editorWith(async () => ({
      provider: 'jira',
      kind: 'issue',
      site: 'acme.atlassian.net',
      key: 'APP-7',
      ref: 'APP-7',
      url: 'https://acme.atlassian.net/browse/APP-7',
      available: true,
      title: 'Migrar o deploy',
      state: 'progress',
      stateLabel: 'Em revisão',
      person: null,
    }));
    await new Promise((resolve) => setTimeout(resolve));
    const card = editor.view.dom.querySelector<HTMLAnchorElement>('.tramaki-integration-card')!;
    expect(card.textContent).toContain('APP-7 · sem responsável');
    expect(card.querySelector('.is-progress')?.textContent).toBe('Em revisão');
  });

  it('sem resposta, fica só o link com a referência', async () => {
    editor = editorWith(async () => null);
    await new Promise((resolve) => setTimeout(resolve));
    const card = editor.view.dom.querySelector<HTMLAnchorElement>('.tramaki-integration-card')!;
    expect(card.href).toBe(URL_ISSUE);
    expect(card.textContent).toContain('acme/app#3');
    expect(card.querySelector('[class*="__state"]')).toBeNull();
  });
});
