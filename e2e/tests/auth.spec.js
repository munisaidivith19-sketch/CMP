import { test, expect, login } from './fixtures.js';

test('a guest opening a protected page is sent to sign-in', async ({ page, issues }) => {
  await page.goto('/attendance');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect([...issues]).toEqual([]);
});

test('a wrong password is refused with a clear message and no session', async ({ page, issues }) => {
  // A separate account so the strike does not touch the accounts other specs use.
  await page.goto('/login');
  await page.getByLabel('Email').fill('sneha@campus.edu');
  await page.getByLabel('Password', { exact: true }).fill('Wrong-password-1');
  issues.allow((url, status) => url.endsWith('/api/auth/login') && status === 401);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Reruns add strikes to the same account, so after a few runs the lockout answers instead; both refuse.
  await expect(page.getByText(/invalid (email or password|credentials)|Account Temporarily Locked/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('sign in, then sign out ends the session', async ({ page, issues }) => {
  await login(page, issues, 'faculty');
  await page.locator('button[aria-haspopup="menu"]').first().click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  // The session is really gone: a protected page sends us back to sign-in.
  issues.state.signedIn = false;
  await page.goto('/attendance');
  await expect(page).toHaveURL(/\/login/);
});

test('a student cannot open admin-only pages', async ({ page, issues }) => {
  await login(page, issues, 'student');
  for (const path of ['/admin/users', '/admin/clubs', '/admin/security', '/admin/complaints', '/gate-pass/in', '/console']) {
    await page.goto(path);
    await expect(page, `${path} is refused`).not.toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}$`));
  }
  // The API refuses too, not only the UI.
  const res = await page.request.get('/api/users');
  expect([401, 403]).toContain(res.status());
});
