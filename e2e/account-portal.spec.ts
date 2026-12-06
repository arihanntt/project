import { test, expect } from '@playwright/test';

test('frontend account portal, local vault, contacts, and command palette work end-to-end', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  // Homepage
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Encrypt it, hide it/i })).toBeVisible();

  // Dashboard
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  // Vault: initialize, save recovery key, encrypt note, lock, unlock
  await page.goto('/vault', { waitUntil: 'domcontentloaded' });
  await page.fill('#vault-create-pw', 'VaultPass!2026');
  await page.fill('#vault-confirm-pw', 'VaultPass!2026');
  await page.getByRole('button', { name: 'Create Encrypted Vault' }).click();

  await expect(page.getByText('Save your Recovery Key — shown once')).toBeVisible();
  await page.getByRole('button', { name: 'I have saved my recovery key' }).click();

  await page.getByRole('button', { name: 'New Encrypted Note' }).click();
  await page.getByPlaceholder('Note title').fill('Secret Plan');
  await page.getByPlaceholder('Secret note content…').fill('Zero knowledge local note 42');
  await page.getByRole('button', { name: 'Encrypt & Save Note' }).click();

  await expect(page.getByText('Secret Plan.txt')).toBeVisible();
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByText('Zero knowledge local note 42')).toBeVisible();

  await page.getByRole('button', { name: 'Lock Vault' }).click();
  await expect(page.getByRole('button', { name: 'Unlock Vault' })).toBeVisible();

  await page.fill('#vault-unlock-pw', 'VaultPass!2026');
  await page.getByRole('button', { name: 'Unlock Vault' }).click();
  await expect(page.getByText('Secret Plan.txt')).toBeVisible();

  // Sharing & Contacts safety number
  await page.goto('/sharing', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Contacts & Safety Numbers' }).click();
  await page.fill('#c-label', 'Alice');
  await page.fill('#c-handle', 'alice@example.com');
  await page.fill('#c-pub', 'ab'.repeat(32));
  await page.getByRole('button', { name: 'Compute Safety Number & Save' }).click();
  await expect(page.getByText('Safety number:')).toBeVisible();

  // Settings & Notifications
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();

  await page.goto('/studio', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Multi-Media Studio' })).toBeVisible();

  await page.goto('/forensics', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Steganalysis & Forensics Lab' })).toBeVisible();

  await page.goto('/network-lab', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Network Covert-Channel Lab' })).toBeVisible();

  await page.goto('/wiki', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Steganography Wiki' })).toBeVisible();

  await page.goto('/compare', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'How StealthDrop Compares' })).toBeVisible();

  // Command palette shortcut
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  await page.keyboard.press('Escape');

  expect(errors, errors.join('\n')).toEqual([]);
});
