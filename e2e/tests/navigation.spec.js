import { test, expect, login, ERROR_TEXT } from './fixtures.js';

/**
 * Every role signs in and opens every page its sidebar offers, in one SPA
 * session, clicking the menu the way a user does (menu button → docked
 * sidebar; collapsed groups expanded). A page passes when it renders without
 * an error boundary, a "Could not load data" state, the 404 page, an uncaught
 * error, a console error or a 5xx API response.
 */
const ROLES = ['student', 'faculty', 'hod', 'principal', 'dean', 'ao', 'chairman', 'warden', 'club_admin', 'security', 'admin'];

async function openMenu(page) {
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible().catch(() => false)) await menu.click();
  const aside = page.getByRole('complementary', { name: 'Main menu' });
  await expect(aside).not.toHaveAttribute('inert', /.*/);
  return aside;
}

/** Clicks a sidebar link, first expanding the collapsed group (Academics, Connect) that holds it. */
async function clickNav(aside, href) {
  const link = aside.locator(`a[href="${href}"]`).first();
  // A collapsed group's links are faded out and inert, not hidden.
  if (await link.evaluate((a) => Boolean(a.closest('[inert]')))) {
    const panelId = await link.evaluate((a) => a.closest('[inert]').id);
    await aside.locator(`button[aria-controls="${panelId}"]`).click();
  }
  await link.click();
}

/** Waits for the page's loading skeletons/spinners to go, without relying on network idle (sockets stay open). */
async function settle(page) {
  await page.waitForTimeout(300);
  await expect(page.locator('.animate-pulse, [aria-busy="true"], .animate-spin')).toHaveCount(0, { timeout: 15_000 }).catch(() => {});
}

for (const role of ROLES) {
  test(`${role}: every sidebar page renders`, async ({ page, issues }) => {
    test.setTimeout(240_000);
    await login(page, issues, role);
    let aside = await openMenu(page);
    const hrefs = await aside.locator('a[href^="/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
    expect(hrefs.length, 'the sidebar lists pages').toBeGreaterThan(2);
    const broken = [];
    for (const href of hrefs) {
      aside = await openMenu(page);
      await clickNav(aside, href);
      await settle(page);
      const text = await page.locator('main').first().innerText().catch(() => page.locator('body').innerText());
      if (/This part of VEXON hit a problem/i.test(text)) broken.push(`${href}: error boundary`);
      else if (/Could not load data/i.test(text)) broken.push(`${href}: could not load data`);
      else if (/page not found/i.test(text)) broken.push(`${href}: not found`);
      else if (ERROR_TEXT.test(text)) broken.push(`${href}: error text "${text.match(ERROR_TEXT)[0]}"`);
      if (new URL(page.url()).pathname === '/login') { broken.push(`${href}: signed out`); break; }
    }
    expect(broken, `pages broken for ${role}`).toEqual([]);
  });
}
