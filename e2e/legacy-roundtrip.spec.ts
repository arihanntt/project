import { test, expect } from '@playwright/test';
import path from 'node:path';

const COVER = path.resolve(__dirname, '../tests/fixtures/cover.png');

test('encode → download → decode round trip in a real browser', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/encode', { waitUntil: 'load' });
  await page.setInputFiles('#cover-input', COVER);
  await page.fill('#secret-text', 'Round trip check 123');
  await page.fill('#main-pw', 'TestPass!42');

  // Decoy panel carries the EXPERIMENTAL warning
  await page.getByText('Advanced — Decoy mode').click();
  await expect(page.getByRole('note')).toContainText('EXPERIMENTAL');

  await page.click('#embed-btn');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-stego').click(),
  ]);
  const out = path.resolve(__dirname, '../test-results/stego-out.png');
  await download.saveAs(out);

  await page.goto('/decode', { waitUntil: 'domcontentloaded' });
  await page.setInputFiles('#stego-img-input', out);

  // wrong password first
  await page.fill('#decode-pw', 'wrong-password');
  await page.click('#decode-btn');
  await expect(page.locator('.error-box')).toContainText('Wrong password');

  await page.fill('#decode-pw', 'TestPass!42');
  await page.click('#decode-btn');
  await expect(page.getByText('Round trip check 123')).toBeVisible();
  await expect(page.getByText('✓ Authenticated')).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});

