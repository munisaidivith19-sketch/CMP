import { test as base, expect } from '@playwright/test';
import { PASSWORD } from '../scripts/env.mjs';

export const ACCOUNTS = {
  admin: 'admin@campus.edu',
  faculty: 'faculty@campus.edu',
  hod: 'hod@campus.edu',
  principal: 'principal@campus.edu',
  dean: 'dean@campus.edu',
  ao: 'ao@campus.edu',
  chairman: 'chairman@campus.edu',
  warden: 'warden@campus.edu',
  club_admin: 'clubadmin@campus.edu',
  security: 'security@campus.edu',
  student: 'student@campus.edu',
};

/**
 * Only one response is expected to fail: the app's "is there a session?"
 * refresh call before anyone has signed in. Everything else — uncaught page
 * errors, console errors, 5xx API responses — fails the test.
 */
function isExpectedGuestRefresh(url, status, signedIn) {
  return !signedIn && status === 401 && url.endsWith('/api/auth/refresh');
}

export const test = base.extend({
  issues: async ({ page }, use, testInfo) => {
    const issues = [];
    const state = { signedIn: false, allow: [] };
    page.on('pageerror', (e) => issues.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      // The browser echoes every failed response to the console; those are judged by status below.
      if (/^Failed to load resource: the server responded with a status of \d+/.test(text)) return;
      issues.push(`console.error: ${text}`);
    });
    page.on('response', (r) => {
      const url = r.url();
      if (!url.includes('/api/')) return;
      const status = r.status();
      if (isExpectedGuestRefresh(url, status, state.signedIn)) return;
      if (state.allow.some((rule) => rule(url, status, r.request().method()))) return;
      if (status >= 500) issues.push(`HTTP ${status} ${r.request().method()} ${url}`);
    });
    issues.state = state;
    /** Mark a specific non-2xx response as expected for this test (e.g. a deliberate 403). */
    issues.allow = (rule) => state.allow.push(rule);
    await use(issues);
    if (issues.length) testInfo.annotations.push({ type: 'issues', description: issues.join('\n') });
    expect([...issues], 'no uncaught errors, console errors or 5xx API responses').toEqual([]);
  },
});

export { expect };

/** Sign in through the real login form; accepts first-sign-in Terms if asked. */
export async function login(page, issues, role) {
  const email = ACCOUNTS[role] || role;
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  issues.state.signedIn = true;
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
  // First sign-in: the role's Terms must be accepted before the app opens.
  const shell = page.getByRole('button', { name: /^(Open|Close) menu$/ });
  const terms = page.getByRole('checkbox', { name: /I have read and agree/i });
  await expect(shell.or(terms).first()).toBeVisible({ timeout: 20_000 });
  if (await terms.isVisible()) {
    await terms.check();
    await page.getByRole('button', { name: 'Agree and continue' }).click();
  }
  await expect(shell).toBeVisible({ timeout: 20_000 });
}

/** Visible text that means a page crashed into an error boundary or failed to load. */
export const ERROR_TEXT = /something went wrong|unexpected error|failed to load|cannot read properties|is not a function|undefined is not/i;
