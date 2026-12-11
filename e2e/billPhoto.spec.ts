import { expect, test } from '@playwright/test';
import { startDemo } from './helpers';

/** Draws a simple printed supplier bill in the page and returns it as JPEG bytes. */
async function billJpeg(page: import('@playwright/test').Page) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1240; c.height = 1000;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    const L = (t: string, x: number, y: number, s = 30, b = '') => { g.font = `${b} ${s}px Arial`; g.fillText(t, x, y); };
    L('DUBAI FABRIC WHOLESALE', 60, 90, 48, 'bold'); L('TRN: 100678901200003', 60, 150);
    L('TAX INVOICE', 60, 230, 40, 'bold'); L('Invoice No: DFW-7781', 60, 290); L('Date: 09/12/2026', 760, 290);
    L('Chiffon Plain CP-100 Black', 60, 420); L('120 yds', 600, 420); L('6.50', 800, 420); L('780.00', 1000, 420);
    L('Dhamaal DH-220 Maroon', 60, 480); L('60 yds', 600, 480); L('9.00', 800, 480); L('540.00', 1000, 480);
    L('Sub Total 1,320.00', 760, 620); L('VAT 5% 66.00', 760, 680); L('Grand Total AED 1,386.00', 700, 750, 34, 'bold');
    const url = c.toDataURL('image/jpeg', 0.92);
    return url.slice(url.indexOf(',') + 1);
  });
  return Buffer.from(b64, 'base64');
}

test('fill a purchase bill from a photo (read on the device)', async ({ page }) => {
  await startDemo(page);
  await page.goto('/#/docs/purchase_bill/new');
  await page.getByRole('button', { name: 'Fill from photo' }).click();
  await page.getByTestId('bill-photo-file').setInputFiles({ name: 'bill.jpeg', mimeType: 'image/jpeg', buffer: await billJpeg(page) });

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('scan-party')).toContainText('Dubai Fabric Wholesale', { timeout: 45_000 });
  await expect(dialog.getByText('DFW-7781')).toBeVisible();
  await expect(dialog.getByTestId('scan-lines')).toContainText('120 yard');
  await dialog.getByRole('button', { name: 'Fill the bill' }).click();

  await expect(page.getByPlaceholder(/search party/i)).toHaveValue('Dubai Fabric Wholesale');
  await expect(page.getByLabel('Supplier bill / reference no.')).toHaveValue('DFW-7781');
  await expect(page.getByText('1,386.00').first()).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Purchase Bill PB-/ })).toBeVisible();
  await expect(page.getByText('Chiffon Plain CP-100 Black')).toBeVisible();
});
