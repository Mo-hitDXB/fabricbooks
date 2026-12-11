import { expect, test } from '@playwright/test';

/** Admin creates an account, adds Staff; Staff sees only what they may; QR scan shows stock left. */
test('admin sign-up, staff limits and QR stock lookup', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.getByRole('button', { name: /create account/i }).click();
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('PIN (4–8 digits)').fill('2468');
  await page.getByLabel('PIN again').fill('2468');
  await page.getByRole('button', { name: 'Create Admin account' }).click();
  await page.getByRole('button', { name: /demo data/i }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Sales this month')).toBeVisible();

  // add a staff member
  await page.goto('/#/settings/users');
  await page.getByRole('button', { name: 'Add staff' }).click();
  await page.getByPlaceholder('e.g. Rahul').fill('Rahul');
  await page.getByLabel('PIN (4–8 digits)').fill('1357');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Rahul' })).toBeVisible();

  // the item's QR code holds the item id
  await page.goto('/#/items');
  await page.getByText('Chiffon Plain').first().click();
  await expect(page.getByRole('img', { name: /QR code for Chiffon Plain/ })).toBeVisible();
  const itemId = page.url().split('/items/')[1];

  // switch to staff
  await page.getByRole('button', { name: /Al Noor/ }).click();
  await page.getByRole('button', { name: /switch user/i }).click();
  await page.getByRole('button', { name: /all sign-in options/i }).click();
  await page.getByRole('button', { name: /staff login/i }).click();
  await page.getByLabel('PIN').fill('0000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Wrong PIN')).toBeVisible();
  await page.getByLabel('PIN').fill('1357');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Rahul' })).toBeVisible();
  await expect(page.getByText('Sales this month')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Cash & Bank' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await page.goto('/#/reports/pnl');
  await expect(page.getByText("You don't have access to this report.")).toBeVisible();

  // scan (typed, as a USB scanner would) → stock left per location
  await page.goto('/#/scan');
  await page.getByLabel('Barcode or design number').fill(`FBITEM:${itemId}`);
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByText('Left in stock')).toBeVisible();
  await expect(page.getByText(/yard · [\d.]+ roll/).first()).toBeVisible();
  await expect(page.getByText('Shop', { exact: true })).toBeVisible();
});
