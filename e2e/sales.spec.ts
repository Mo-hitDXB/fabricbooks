import { expect, test } from '@playwright/test';
import { pickFromCombo, startDemo } from './helpers';

test('invoice → PDF → payment → paid, books stay balanced', async ({ page }) => {
  await startDemo(page);
  const year = new Date().getFullYear();

  await page.goto('/#/docs/sale_invoice/new');
  await pickFromCombo(page, /search party/i, 'Layla', /Layla Couture/);
  await pickFromCombo(page, /search item/i, 'White', /Chiffon Plain.*White/);
  await page.getByLabel('Quantity').fill('20');
  await page.getByRole('textbox', { name: 'Rate' }).first().fill('12.50');
  await expect(page.getByText('Grand total (AED)')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  // Device-only mode: a final number straight away, never TMP-
  await expect(page.getByRole('heading', { name: new RegExp(`Tax Invoice INV-${year}-\\d{4}`) })).toBeVisible();
  await expect(page.getByText('263.00').first()).toBeVisible(); // 250.00 + 5 % VAT = 262.50, rounded to 263.00
  await expect(page.getByText('Unpaid').first()).toBeVisible();

  // The PDF is generated (download in the browser)
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /PDF/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

  // Full payment
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByRole('heading', { name: /Payment In/ })).toBeVisible();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();

  // Double entry still balances
  await page.goto('/#/accounts');
  await expect(page.getByText(/Books check.*balanced/)).toBeVisible();
});

test('estimate converts to invoice and stock drops in the shop only', async ({ page }) => {
  await startDemo(page);
  await page.goto('/#/stock');
  const row = page.getByRole('row', { name: /Rangoli Print.*Brown/ }).first();
  const before = (await row.locator('td').nth(1).innerText()).replace(/,/g, '');

  await page.goto('/#/docs/estimate/new');
  await pickFromCombo(page, /search party/i, 'Fashion', /Fashion Hub/);
  await pickFromCombo(page, /search item/i, 'Brown', /Rangoli.*Brown/);
  await page.getByLabel('Quantity').fill('10');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Estimate/ })).toBeVisible();

  await page.getByRole('button', { name: /Tax Invoice/ }).first().click();
  await expect(page.getByRole('heading', { name: 'New Tax Invoice' })).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Tax Invoice INV-/ })).toBeVisible();
  await expect(page.getByText('Linked documents')).toBeVisible();

  await page.goto('/#/stock');
  const shopQty = async () => Number((await page.getByRole('row', { name: /Rangoli Print.*Brown/ }).first().locator('td').nth(1).innerText()).replace(/,/g, ''));
  await expect.poll(shopQty).toBe(Number(before) - 10);
});

test('every report opens', async ({ page }) => {
  await startDemo(page);
  await page.goto('/#/reports');
  const links = await page.locator('main a[href^="#/reports/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(links.length).toBeGreaterThan(15);
  for (const href of links) {
    await page.goto('/' + href);
    await expect(page.locator('main h1')).not.toHaveText('');
    await expect(page.locator('main table, main :text("No data for this period")').first()).toBeVisible({ timeout: 15_000 });
  }
});
