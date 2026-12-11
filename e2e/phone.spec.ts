import { expect, test } from '@playwright/test';
import { startDemo } from './helpers';

test('phone layout: bottom bar, new bill, save bar above the bar', async ({ page }) => {
  await startDemo(page);
  const bar = page.locator('nav.fixed');
  await expect(bar).toBeVisible();
  await bar.getByText('New bill').click();
  await expect(page.getByRole('heading', { name: 'New Tax Invoice' })).toBeVisible();
  const save = await page.getByRole('button', { name: 'Save', exact: true }).boundingBox();
  const nav = await bar.boundingBox();
  expect(save!.y + save!.height).toBeLessThanOrEqual(nav!.y);
});

test('works offline after loading', async ({ page, context }) => {
  await startDemo(page);
  await context.setOffline(true);
  await page.evaluate(() => { location.hash = '#/parties'; });
  await expect(page.getByText('Rania Boutique')).toBeVisible();
  await context.setOffline(false);
});
