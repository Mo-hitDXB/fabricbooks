import { expect, type Page } from '@playwright/test';

/** Fresh browser profile → "this device only" → demo company. */
export async function startDemo(page: Page) {
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.getByRole('button', { name: /admin login/i }).click();
  await page.getByRole('button', { name: /continue without a pin/i }).click();
  await page.getByRole('button', { name: /demo data/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 30_000 });
}

export async function pickFromCombo(page: Page, placeholder: RegExp, text: string, option: RegExp) {
  const box = page.getByPlaceholder(placeholder).first();
  await box.click();
  await box.fill(text);
  await page.getByRole('option', { name: option }).first().click();
}
