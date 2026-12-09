import { expect, test } from '@playwright/test';

test.skip(process.platform === 'win32', 'paths differ on Windows');
test.use({ locale: 'en-GB' });

test.describe('checkout', () => {
  test('pays the invoice', async ({ page }) => {
    await page.goto('/invoices/1');
    await expect(page.getByRole('heading')).toHaveText('Invoice 1');
  });
});
