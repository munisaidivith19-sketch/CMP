import { test, expect, login } from './fixtures.js';

/**
 * Real end-to-end workflows: what one user creates through the UI is saved
 * and is visible to the user it is meant for. Each run uses a unique stamp,
 * so reruns against the same seeded database never collide.
 */
const stamp = `E2E ${Date.now().toString(36)}`;
const dialog = (page) => page.getByRole('dialog');
/** Waits up to `ms` for the element to show; false if it never does (isVisible() does not wait). */
const appears = (locator, ms = 5_000) => locator.waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);

test.describe.serial('announcements', () => {
  const title = `${stamp} principal notice`;

  test('the principal publishes a campus-wide announcement', async ({ page, issues }) => {
    await login(page, issues, 'principal');
    await page.goto('/announcements');
    await page.getByRole('button', { name: 'New announcement' }).click();
    await dialog(page).getByLabel('Title').fill(title);
    await dialog(page).getByLabel('Message').fill('End-to-end test announcement body.');
    await dialog(page).getByRole('button', { name: 'Publish' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(title).first()).toBeVisible();
  });

  test('a student sees it', async ({ page, issues }) => {
    await login(page, issues, 'student');
    await page.goto('/announcements');
    await expect(page.getByText(title).first()).toBeVisible();
  });
});

test('a student registers a grievance and sees it in the list', async ({ page, issues }) => {
  await login(page, issues, 'student');
  await page.goto('/complaints');
  await page.getByRole('button', { name: 'Register grievance' }).first().click();
  const d = dialog(page);
  await d.getByRole('button', { name: 'Visible' }).click();
  const category = d.getByLabel('Grievance category');
  await category.selectOption({ index: 0 });
  const sub = d.getByLabel(/^(Academic category|Select category)$/);
  if (await sub.count()) await sub.selectOption({ index: 1 });
  await d.getByLabel('Escalate to').selectOption({ index: 1 });
  const text = `${stamp} the projector in room 204 has not worked for a week.`;
  await d.getByLabel('Grievance description').fill(text);
  await d.getByRole('button', { name: 'Submit grievance' }).click();
  await expect(d).toHaveCount(0);
  // The list shows category and reference; the newest one opens to the description.
  await page.locator('main a[href^="/complaints/"]').first().click();
  await expect(page).toHaveURL(/\/complaints\/[a-f0-9]{24}/);
  await expect(page.getByText(text).first()).toBeVisible();
});

test('a student reports a lost item and it is listed', async ({ page, issues }) => {
  await login(page, issues, 'student');
  await page.goto('/lost-found');
  await page.getByRole('button', { name: 'Report lost item' }).first().click();
  const d = dialog(page);
  const item = `${stamp} blue water bottle`;
  await d.getByLabel('Item').fill(item);
  await d.getByLabel('Last seen at').fill('Library, 2nd floor');
  const now = new Date(Date.now() - 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  await d.getByLabel('When').fill(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`);
  await d.getByRole('button', { name: 'Submit report' }).click();
  await expect(d).toHaveCount(0);
  await page.goto('/lost-found');
  await expect(page.getByText(item).first()).toBeVisible();
});

test.describe.serial('discussions', () => {
  const title = `${stamp} how do I prepare for the DBMS lab exam?`;

  test('a student starts a discussion and replies to it', async ({ page, issues }) => {
    await login(page, issues, 'student');
    await page.goto('/discussions');
    await page.getByRole('button', { name: 'New discussion' }).first().click();
    await dialog(page).getByLabel('Title').fill(title);
    await dialog(page).getByLabel('Details').fill('Any tips on which experiments are usually asked?');
    await dialog(page).getByRole('button', { name: 'Post' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await page.getByText(title).first().click();
    await expect(page).toHaveURL(/\/discussions\/[a-f0-9]{24}/);
    await page.getByPlaceholder('Write a helpful reply…').fill(`${stamp} reply: practise joins and normalisation.`);
    await page.getByRole('button', { name: 'Reply' }).click();
    await expect(page.getByText(`${stamp} reply`).first()).toBeVisible();
  });

  test('faculty can open it', async ({ page, issues }) => {
    await login(page, issues, 'faculty');
    await page.goto('/discussions');
    await page.getByText(title).first().click();
    await expect(page.getByText(`${stamp} reply`).first()).toBeVisible();
  });
});

test('a student registers for an upcoming event, then cancels', async ({ page, issues }) => {
  await login(page, issues, 'student');
  await page.goto('/events');
  await expect(page.locator('main a[href^="/events/"]').first()).toBeVisible();
  const links = await page.locator('main a[href^="/events/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))].filter((h) => /^\/events\/[a-f0-9]{24}$/.test(h)));
  let done = false;
  for (const href of links) {
    await page.goto(href);
    // Wait for the event to load (its seat count), then see whether it is open to this student.
    await expect(page.locator('main').getByText(/registered/).first()).toBeVisible();
    const register = page.locator('main').getByRole('button', { name: /^Register$/ }).last();
    if (!(await appears(register, 1_500))) continue;
    await register.click();
    const registered = page.locator('main').getByRole('button', { name: /^Registered$/ }).last();
    await expect(registered).toBeVisible();
    // Saved on the server: still registered after a reload.
    await page.reload();
    await expect(registered).toBeVisible();
    await registered.click();
    await expect(page.locator('main').getByRole('button', { name: /^Register$/ }).last()).toBeVisible();
    done = true;
    break;
  }
  expect(done, 'some seeded upcoming event is open for registration').toBe(true);
});

test.describe.serial('gate pass', () => {
  test('without a parent mobile on file, a gate pass request is refused with a clear reason', async ({ page, issues }) => {
    // The seeded student has no parent mobile; the parent OTP needs one.
    await login(page, issues, 'student');
    await page.goto('/gate-pass');
    test.skip(await appears(page.getByRole('button', { name: 'Cancel this pass' })), 'a pass is already open');
    await page.getByRole('button', { name: /^Request (gate pass|outing)$/ }).first().click();
    const d = dialog(page);
    await d.getByLabel('Description').fill(`${stamp} family function at home`);
    await d.getByLabel('State').selectOption({ index: 1 });
    await d.getByLabel('District').fill('Chennai');
    await d.getByLabel('Village / area').fill('Adyar');
    const refused = page.waitForResponse((r) => r.url().endsWith('/api/gate-pass') && r.request().method() === 'POST');
    await d.getByRole('button', { name: 'Submit request' }).click();
    const res = await refused;
    if (res.status() === 422) await expect(page.getByText(/parent.s mobile number is not on file/i).first()).toBeVisible();
    else expect(res.status(), 'already has a parent mobile from an earlier run').toBe(201);
  });

  test('the admin adds the parent mobile', async ({ page, issues }) => {
    await login(page, issues, 'admin');
    await page.goto('/admin/users');
    await page.getByPlaceholder('Search name, email, roll no…').fill('student@campus.edu');
    await page.getByRole('button', { name: /Actions for .*Divya Krishnan/ }).first().click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const d = dialog(page);
    await d.getByLabel('Parent mobile').fill('9876543210');
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(d).toHaveCount(0);
  });

  test('the student requests a normal gate pass, sees it pending, and cancels it', async ({ page, issues }) => {
    await login(page, issues, 'student');
    await page.goto('/gate-pass');
    const cancelThis = page.getByRole('button', { name: 'Cancel this pass' });
    if (await appears(cancelThis)) {
      await cancelThis.click();
      await page.getByRole('button', { name: 'Cancel pass' }).click();
      await expect(cancelThis).toHaveCount(0);
    }
    await page.getByRole('button', { name: /^Request (gate pass|outing)$/ }).first().click();
    const d = dialog(page);
    await expect(d.getByLabel("Parent's mobile number (registered)")).toHaveValue(/3210$/);
    await d.getByLabel('Description').fill(`${stamp} family function at home`);
    await d.getByLabel('State').selectOption({ index: 1 });
    await d.getByLabel('District').fill('Chennai');
    await d.getByLabel('Village / area').fill('Adyar');
    await d.getByRole('button', { name: 'Submit request' }).click();
    await expect(d).toHaveCount(0);
    await expect(cancelThis).toBeVisible();
    await cancelThis.click();
    await page.getByRole('button', { name: 'Cancel pass' }).click();
    await expect(cancelThis).toHaveCount(0);
  });
});

test('a student messages a faculty member in chat', async ({ page, issues }) => {
  await login(page, issues, 'student');
  await page.goto('/chat');
  await page.getByRole('button', { name: /New (message|conversation)/ }).first().click();
  await dialog(page).getByPlaceholder('Search people by name, department or skill').fill('CSE');
  await dialog(page).getByRole('button').filter({ hasText: /Faculty · CSE/ }).first().click();
  await expect(page).toHaveURL(/\/chat\/[a-f0-9]{24}/);
  const text = `${stamp} hello from the e2e test`;
  await page.getByLabel('Message').fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(text).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(text).first()).toBeVisible();
});

test.describe.serial('admin creates a login', () => {
  const email = `e2e.${Date.now().toString(36)}@campus.edu`;
  const temp = 'Temp@Pass9876';

  test('the admin creates a security-staff login', async ({ page, issues }) => {
    await login(page, issues, 'admin');
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Create login' }).click();
    const d = dialog(page);
    const tab = d.getByRole('tab', { name: 'Security' });
    test.skip(!(await appears(tab)), 'the seeded admin has no Security account type delegated');
    await tab.click();
    // Title and gender must agree (the form refuses e.g. Ms + Male).
    await d.getByLabel('Gender').selectOption({ label: 'Male' });
    await d.getByLabel('Title').selectOption({ label: 'Mr' });
    await d.getByLabel('Full name').fill(`E2E Guard ${Date.now().toString(36)}`);
    await d.getByLabel('Employee ID').fill(`E2E${Date.now().toString(36).toUpperCase()}`);
    await d.getByLabel('College email (username)').fill(email);
    await d.getByLabel('Set password').fill(temp);
    await d.getByRole('button', { name: /^Create .* login$/ }).click();
    // On success the form clears for the next account and a toast confirms it.
    await expect(page.getByText(`Security login created`).first()).toBeVisible();
    await expect(d.getByLabel('College email (username)')).toHaveValue('');
    await d.getByRole('button', { name: 'Close' }).first().click();
    await expect(d).toHaveCount(0);
    await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
    await expect(page.getByText(email).first()).toBeVisible();
  });

  test('the new account must set its own password, accept the Terms, then gets in', async ({ page, issues }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(temp);
    issues.state.signedIn = true;
    await page.getByRole('button', { name: 'Sign in' }).click();
    // A temporary password must be replaced before anything else.
    await expect(page.getByText('Set your own password to continue')).toBeVisible({ timeout: 20_000 });
    await page.getByLabel('Current password').fill(temp);
    await page.getByLabel('New password', { exact: true }).fill('Own@Pass2468');
    await page.getByLabel('Confirm new password').fill('Own@Pass2468');
    await page.getByRole('button', { name: 'Update password' }).click();
    // Then the role's Terms, if not accepted yet, and the app opens.
    const shell = page.getByRole('button', { name: /^(Open|Close) menu$/ });
    const terms = page.getByRole('checkbox', { name: /I have read and agree/i });
    await expect(shell.or(terms).first()).toBeVisible({ timeout: 20_000 });
    if (await terms.isVisible()) {
      await terms.check();
      await page.getByRole('button', { name: 'Agree and continue' }).click();
    }
    await expect(shell).toBeVisible({ timeout: 20_000 });
  });
});

test('a student applies for leave next week, sees it pending, and cancels it', async ({ page, issues }) => {
  await login(page, issues, 'student');
  await page.goto('/attendance');
  await page.getByRole('button', { name: 'OD / Leave Requests' }).click();
  await page.getByRole('button', { name: 'Apply OD / Leave' }).click();
  const d = dialog(page);
  await d.getByRole('button', { name: 'Leave Request' }).click();
  // A week ahead, on a weekday, so the 5 PM cut-off never applies.
  const day = new Date();
  day.setDate(day.getDate() + 7);
  while ([0, 6].includes(day.getDay())) day.setDate(day.getDate() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  const key = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  await d.getByLabel('From Date *').fill(key);
  await d.getByLabel('To Date *').fill(key);
  await d.getByLabel('Category *').selectOption({ index: 1 });
  const reason = `${stamp} family function out of town`;
  await d.getByLabel('Purpose & Explanation *').fill(reason);
  await d.getByRole('button', { name: 'Submit Request' }).click();
  await expect(d).toHaveCount(0);
  const row = page.locator('main').getByText(reason).first();
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: 'Cancel Request' }).first().click();
  await page.getByRole('button', { name: 'OK, Cancel Request' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
