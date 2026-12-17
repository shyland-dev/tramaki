import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { adminEmail, type Person, signUp, stamp } from './helpers.ts';

// Acessibilidade (axe-core, WCAG 2.2 A/AA) nas telas principais, no desktop e no celular com toque.
// Falha em violações sérias ou críticas e em conteúdo mais largo que a tela; as moderadas aparecem no
// relatório, sem quebrar.
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

interface Violation {
  id: string;
  impact: string | null;
  nodes: { target: string[] }[];
}

async function axe(page: Page): Promise<Violation[]> {
  await page.evaluate(axeSource);
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        axe: { run(context: Document, options: object): Promise<{ violations: Violation[] }> };
      }
    ).axe.run(document, {
      resultTypes: ['violations'],
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      // Experimental no axe, mas é WCAG 2.5.3 (A): o nome acessível contém o texto visível (#244).
      rules: { 'label-content-name-mismatch': { enabled: true } },
    }),
  );
  return result.violations;
}

const describe = (violations: Violation[]) =>
  violations.map(
    (v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

const viewports = {
  desktop: { viewport: { width: 1366, height: 768 } },
  'desktop, tema claro': { viewport: { width: 1366, height: 768 } },
  'desktop em meia tela': { viewport: { width: 960, height: 1080 } },
  'tablet em pé': { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  celular: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};

test.describe('acessibilidade', () => {
  let ana: Person;
  const screens: Record<string, string> = { login: '/login' };

  test.beforeAll(async ({ browser }, info) => {
    ana = await signUp(browser, 'Ana A11y', undefined, adminEmail('a11y', info.retry));
    const slug = `a11y-${stamp}`;
    const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: 'Acessibilidade',
      slug,
    });
    const W = `/api/workspaces/${ws.id}`;
    const space = await ana.api<{ id: string }>(`${W}/spaces`, 'POST', { name: 'Guia' });
    const reqs = await ana.api<{ id: string }>(`${W}/spaces/${space.id}/pages`, 'POST', {
      title: 'Requisitos',
    });
    const page = await ana.api<{ id: string }>(`${W}/spaces/${space.id}/pages`, 'POST', {
      title: 'Instalação',
    });
    const text = (value: string) => ({ type: 'text', text: value });
    await ana.api(`${W}/pages/${page.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [text('Antes de começar')] },
          {
            type: 'paragraph',
            content: [
              text('Confira os '),
              { type: 'pageLink', attrs: { pageId: reqs.id, label: 'Requisitos' } },
              text('.'),
            ],
          },
        ],
      },
    });
    const request = await ana.api<{ id: string }>(`${W}/pages/${page.id}/promotions`, 'POST', {
      message: 'Primeira versão',
    });
    // Uma página já aprovada, para a tela da versão oficial.
    await ana.api(`${W}/pages/${reqs.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [text('Node 24.')] }] },
    });
    const approved = await ana.api<{ id: string }>(`${W}/pages/${reqs.id}/promotions`, 'POST', {});
    await ana.api(`${W}/promotions/${approved.id}/approve`, 'POST', {});
    // Email longo de propósito: no celular ele não pode alargar a página.
    await ana.api('/api/auth/organization/invite-member', 'POST', {
      email: `convidado.com.um.email.bem.comprido.${stamp}@example.com`,
      role: 'editor',
      organizationId: ws.id,
    });
    Object.assign(screens, {
      início: '/',
      membros: `/w/${slug}/members`,
      páginas: `/w/${slug}`,
      editor: `/w/${slug}/p/${page.id}`,
      produção: `/w/${slug}/p/${page.id}/prod`,
      'versão oficial': `/w/${slug}/p/${reqs.id}/prod`,
      histórico: `/w/${slug}/p/${page.id}/history`,
      mapa: `/w/${slug}/map`,
      atividade: `/w/${slug}/activity`,
      pedido: `/w/${slug}/publish/${request.id}`,
      'admin: usuários': '/admin/users',
      'admin: workspaces': '/admin/workspaces',
      'admin: integrações': '/admin/integrations',
      'admin: servidor': '/admin/server',
      'admin: auditoria': '/admin/audit',
    });
  });

  test.afterAll(async () => {
    await ana?.page.context().close();
  });

  for (const [size, options] of Object.entries(viewports)) {
    test(`telas principais sem violações sérias (${size})`, async ({ browser }) => {
      const context = await browser.newContext({
        ...options,
        storageState: await ana.page.context().storageState(),
      });
      if (size.includes('tema claro'))
        await context.addInitScript(() => localStorage.setItem('shy-theme', 'light'));
      const page = await context.newPage();
      const serious: string[] = [];
      for (const [name, url] of Object.entries(screens)) {
        // O login é para quem não entrou: limpa a sessão só nessa tela.
        if (name === 'login') await context.clearCookies();
        await page.goto(url);
        await expect(page.locator('main').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const violations = await axe(page);
        const blocking = violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        serious.push(...describe(blocking).map((line) => `${name}: ${line}`));
        // Nada pode passar da largura da tela (rolagem lateral, botões cortados).
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (overflow > 0) serious.push(`${name}: conteúdo passa ${overflow} px da largura da tela`);
        const hiddenTabs = await page.evaluate(() => {
          const last = document.querySelector('.tabs a:last-child');
          return !!last && last.getBoundingClientRect().right > window.innerWidth;
        });
        if (hiddenTabs) serious.push(`${name}: a última aba passa da largura da tela`);
        const minor = violations.filter((v) => !blocking.includes(v));
        if (minor.length)
          test.info().annotations.push({
            type: 'axe',
            description: `${name}: ${describe(minor).join(' | ')}`,
          });
        if (name === 'login')
          await context.addCookies((await ana.page.context().storageState()).cookies);
      }
      expect(serious).toEqual([]);
      await context.close();
    });
  }

  test('no celular, o filtro ativo mostra o nome e os outros só o ícone (#244)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      ...viewports.celular,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    await page.goto(screens['atividade']!);
    const width = async (name: string) =>
      (await page
        .locator('shy-segmented-item', { hasText: name })
        .locator('.tramaki-wide-label')
        .boundingBox())!.width;
    expect(await width('Tudo')).toBeGreaterThan(20);
    expect(await width('Revisões')).toBeLessThan(5);
    await page.getByRole('radio', { name: 'Revisões', exact: true }).click();
    await expect.poll(() => width('Revisões')).toBeGreaterThan(20);
    expect(await width('Tudo')).toBeLessThan(5);
    await context.close();
  });
});
