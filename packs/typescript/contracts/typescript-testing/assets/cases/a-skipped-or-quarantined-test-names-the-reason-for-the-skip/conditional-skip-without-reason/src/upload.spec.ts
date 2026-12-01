import { expect, test } from '@playwright/test';

test.describe('upload', () => {
  test('shows the progress bar', async ({ page }) => {
    test.skip(process.platform === 'win32');
    await page.goto('/upload');
    await expect(page.getByRole('progressbar')).toBeVisible();
  });
});
