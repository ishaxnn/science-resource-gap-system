import { expect, test } from '@playwright/test';

test('live login uses real credentials and hides demo shortcuts', async ({ page }) => {
  await page.goto('/login');

  await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Password' })).toHaveValue('');
  await expect(page.getByText(/demo accounts/i)).toHaveCount(0);
  await expect(page.getByText(/database accounts.*test123456/i)).toHaveCount(0);
});

test('protected pages redirect an unauthenticated visitor to live sign-in', async ({ page }) => {
  await page.goto('/schools');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
});
