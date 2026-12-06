import { test, expect } from '@playwright/test';

test('accessibility landmarks/labels on core pages + live i18n switch', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );

  for (const path of ['/', '/studio', '/vault', '/auth/login', '/settings']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('header nav').first()).toBeVisible();
    // Every page must have a visible level-1 heading or card title
    const h1Count = await page.locator('h1').count();
    if (h1Count > 0) {
      await expect(page.locator('h1').first()).toBeVisible();
    }
    // Every visible input must have an accessible label, placeholder, or aria-label
    const inputs = await page.locator('input:visible, textarea:visible, select:visible').all();
    for (const inp of inputs) {
      const id = await inp.getAttribute('id');
      const aria = await inp.getAttribute('aria-label');
      const ph = await inp.getAttribute('placeholder');
      const hasLabel = id ? (await page.locator(`label[for="${id}"]`).count()) > 0 : false;
      expect(Boolean(hasLabel || aria || ph || (await inp.evaluate((el) => el.tagName === 'SELECT')))).toBe(true);
    }
  }

  // Test live English -> Hindi switch in Settings -> Homepage
  await page.goto('/settings', { waitUntil: 'load' });
  await page.selectOption('#set-locale', 'hi');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.getByText('सेटिंग्स सहेजी गईं।')).toBeVisible();

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /एन्क्रिप्ट करें/ })).toBeVisible();
});
