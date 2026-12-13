import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { type Person, signUp, stamp } from './helpers.ts';

// Acessibilidade (axe-core, WCAG 2.1 A/AA) nas telas principais, no desktop e no celular com toque.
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
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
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
  celular: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};

test.describe('acessibilidade', () => {
  let ana: Person;
  const screens: Record<string, string> = { login: '/login' };

  test.beforeAll(async ({ browser }) => {
    ana = await signUp(browser, 'Ana A11y');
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
      histórico: `/w/${slug}/p/${page.id}/history`,
      mapa: `/w/${slug}/map`,
      atividade: `/w/${slug}/activity`,
      pedido: `/w/${slug}/publish/${request.id}`,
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
});
