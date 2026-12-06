import { test, expect } from '@playwright/test';

test('security headers and auth pages render without errors', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  const res = await page.goto('/auth/login', { waitUntil: 'domcontentloaded' });
  expect(res).not.toBeNull();
  const headers = res!.headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).toContain("'nonce-");

  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

  await page.goto('/auth/signup', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();

  await page.goto('/auth/forgot-password', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});

