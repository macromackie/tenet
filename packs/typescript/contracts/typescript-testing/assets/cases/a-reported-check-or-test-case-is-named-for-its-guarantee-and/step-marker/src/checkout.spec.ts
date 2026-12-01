import { expect, test } from '@playwright/test';

test.describe('Part 1 - checkout', () => {
  test('pays the invoice', async ({ page }) => {
    await test.step('Step 2: open the invoice', async () => {
      await page.goto('/invoices/1');
      await expect(page.getByRole('heading')).toHaveText('Invoice 1');
    });
  });
});
