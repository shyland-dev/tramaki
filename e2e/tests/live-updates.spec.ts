import { expect, test, type Browser } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

// Avisos ao vivo (ADR 0018 e 0028): nada aqui recarrega a página. No segundo caso o SSE nunca
// responde, como no quick tunnel da Cloudflare (self-host sem domínio): entra a consulta longa.
for (const mode of ['sse', 'proxy sem SSE'] as const) {
  test(`ao vivo (${mode}): sino, membros, convites, publicação, atividade e Home`, async ({
    browser,
  }) => {
    const id = mode === 'sse' ? 'sse' : 'poll';
    const ana = await person(browser, `Ana Viva ${id}`);
    const bia = await person(browser, `Bia Viva ${id}`);
    const slug = `vivo-${id}-${stamp}`;
    const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Vivo ${id}`,
      slug,
    });
    const W = `/api/workspaces/${ws.id}`;

    // Bia está na Home, sem workspaces; Ana convida pela tela de membros.
    await bia.page.goto('/');
    await ana.page.goto(`/w/${slug}/members`);
    // Passa do prazo em que o app percebe que o SSE não chega.
    await ana.page.waitForTimeout(6_000);
    const invitation = await bia.waitNotice(() =>
      ana.api<{ id: string }>('/api/auth/organization/invite-member', 'POST', {
        email: bia.email,
        role: 'editor',
        organizationId: ws.id,
      }),
    );
    await expect(ana.page.getByText(bia.email)).toBeVisible();

    // Bia aceita: aparece na Home dela e na lista de membros da Ana.
    await bia.api('/api/auth/organization/accept-invitation', 'POST', {
      invitationId: invitation.id,
    });
    await expect(bia.page.getByRole('link', { name: new RegExp(`Vivo ${id}`) })).toBeVisible();
    await expect(ana.page.getByText(bia.name).first()).toBeVisible();

    // Bia lê a versão publicada e o histórico; Ana publica.
    const space = await ana.api<{ id: string }>(`${W}/spaces`, 'POST', { name: 'Base' });
    const node = await ana.api<{ id: string }>(`${W}/spaces/${space.id}/pages`, 'POST', {
      title: 'Guia',
    });
    const activity = await bia.page.context().newPage();
    await bia.block(activity);
    await activity.goto(`/w/${slug}/activity`);
    await bia.page.goto(`/w/${slug}/p/${node.id}/prod`);
    await ana.page.goto(`/w/${slug}/publish`);
    await bia.page.waitForTimeout(6_000);
    const paragraph = { type: 'text', text: 'Texto que vai para a produção.' };
    await bia.api(`${W}/pages/${node.id}/revisions`, 'POST', {
      content: { type: 'doc', content: [{ type: 'paragraph', content: [paragraph] }] },
      baseRevisionId: null,
    });
    const request = await ana.waitNotice(() =>
      bia.api<{ id: string }>(`${W}/pages/${node.id}/promotions`, 'POST', {}),
    );
    await expect(ana.page.getByRole('link', { name: /Guia/ })).toBeVisible();
    await bia.waitNotice(() => ana.api(`${W}/promotions/${request.id}/approve`, 'POST', {}));
    await expect(bia.page.getByText('Texto que vai para a produção.')).toBeVisible();
    await expect(activity.getByText(/Guia/).first()).toBeVisible();
    await expect(activity.getByText(/aprov|public/i).last()).toBeVisible();

    // Removida do workspace: some da Home sem recarregar.
    await bia.page.goto('/');
    await expect(bia.page.getByRole('link', { name: new RegExp(`Vivo ${id}`) })).toBeVisible();
    await bia.page.waitForTimeout(6_000);
    await ana.api('/api/auth/organization/remove-member', 'POST', {
      memberIdOrEmail: bia.email,
      organizationId: ws.id,
    });
    await expect(bia.page.getByRole('link', { name: new RegExp(`Vivo ${id}`) })).toBeHidden();

    await ana.page.context().close();
    await bia.page.context().close();
  });

  async function person(browser: Browser, name: string) {
    const who = await signUp(browser, name);
    const block = async (page: typeof who.page) => {
      // A resposta nunca chega: é assim que um proxy que segura o SSE aparece para o navegador.
      if (mode !== 'sse') await page.route(/\/events$/, () => undefined);
    };
    await block(who.page);
    return {
      ...who,
      block,
      /** Faz a ação e espera o número do sino subir sozinho. */
      async waitNotice<T>(action: () => Promise<T>): Promise<T> {
        const bell = who.page.getByRole('button', { name: /^Notificações/ });
        const before = await bell.getAttribute('aria-label');
        const result = await action();
        await expect(bell).not.toHaveAttribute('aria-label', before!);
        return result;
      },
    };
  }
}

// Em HTTP sem TLS o navegador abre no máximo 6 conexões por endereço, somando as abas.
test('ao vivo: muitas abas abertas não travam o app', async ({ browser }) => {
  const { page, api } = await signUp(browser, 'Caio Abas');
  const slug = `abas-${stamp}`;
  const ws = await api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Abas',
    slug,
  });
  // No modo headless toda aba conta como visível: o teste diz qual está escondida.
  const setHidden = (tab: typeof page, hidden: boolean) =>
    tab.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);

  const tabs: (typeof page)[] = [];
  for (let i = 0; i < 4; i++) {
    const tab = await page.context().newPage();
    await tab.goto(`/w/${slug}/members`);
    await expect(tab.getByText('Caio Abas').first()).toBeVisible();
    tabs.push(tab);
    await setHidden(tab, true);
    // Passa do prazo em que a aba escondida solta as conexões.
    await tab.waitForTimeout(6_000);
  }

  // De volta à primeira aba: reconecta e mostra o que mudou enquanto estava escondida.
  await api('/api/auth/organization/invite-member', 'POST', {
    email: `abas-${stamp}@example.com`,
    role: 'editor',
    organizationId: ws.id,
  });
  await setHidden(tabs[0]!, false);
  await expect(tabs[0]!.getByText(`abas-${stamp}@example.com`)).toBeVisible();
  await page.context().close();
});
