import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

export interface Violation {
  id: string;
  impact: string | null;
  nodes: { target: string[] }[];
}

/** Violações da tela (WCAG 2.2 A/AA). */
export async function axe(page: Page): Promise<Violation[]> {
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

export const describe = (violations: Violation[]) =>
  violations.map(
    (v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

/** Uma linha por violação séria ou crítica. */
export const blockers = async (page: Page) =>
  describe((await axe(page)).filter((v) => v.impact === 'serious' || v.impact === 'critical'));
