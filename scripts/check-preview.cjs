const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const output = path.resolve('.local/preview-checks');
fs.mkdirSync(output, { recursive: true });
const results = { checks: [], pageErrors: [] };
const base = 'http://127.0.0.1:3000';
const current = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const month = current.slice(0, 7);
const previous = new Date(`${month}-15T12:00:00Z`); previous.setUTCMonth(previous.getUTCMonth() - 1);
async function check(name, fn) {
  try { const detail = await fn(); results.checks.push({ name, status: 'passed', detail }); }
  catch (error) { results.checks.push({ name, status: 'failed', error: error.stack }); }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
}
async function query(context, procedure, input) {
  const url = `${base}/api/trpc/gym.${procedure}` + (input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`);
  const response = await context.request.get(url);
  const data = await response.json();
  return { status: response.status(), data: data.result?.data?.json, error: data.error };
}
async function login(page, label) {
  await page.goto(base);
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('.gf-sidebar').waitFor();
  await page.locator('.gx-loading-inline').waitFor({ state: 'hidden' });
}
async function logout(page) {
  await page.locator('.gf-topbar').getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
}
function nav(page, label) { return page.locator('.gf-sidebar .gf-nav button').filter({ has: page.getByText(label, { exact: true }) }).click(); }
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Kolkata' });
    const page = await ownerContext.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', error => results.pageErrors.push(String(error)));
    await check('Sign-in and administrator dashboard', async () => {
      await page.goto(base);
      assert.equal(await page.locator('.gf-sidebar').count(), 0);
      await page.screenshot({ path: path.join(output, 'login.png'), fullPage: true });
      await login(page, 'Administrator');
      await page.getByText('Members to follow up', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('Preview role').count(), 0);
      await page.screenshot({ path: path.join(output, 'administrator.png'), fullPage: true });
      return 'Fresh browsers require a login; role switching is removed.';
    });
    let people;
    await check('Administrator member records, fees, workouts and weight', async () => {
      people = (await query(ownerContext, 'members')).data;
      assert.ok(people.length >= 9);
      await nav(page, 'Members');
      await page.getByRole('button', { name: 'View Rahul Sharma', exact: true }).click();
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      await page.getByLabel('Month', { exact: true }).fill(previous.toISOString().slice(0, 7));
      await page.getByText('Weight over time', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(output, 'administrator-weight.png'), fullPage: true });
      assert.equal(await page.getByRole('button', { name: 'Edit weigh-in', exact: true }).count(), 4);
      await page.getByRole('button', { name: 'Workouts', exact: true }).click();
      await page.getByText('Personal records', { exact: true }).waitFor();
      assert.equal(await page.locator('.gx-pr').count(), 3);
      return 'Administrator can open member weight, workout and PR records.';
    });
    await check('Fee settings are unset and changes preserve existing dues and receipts', async () => {
      const before = (await query(ownerContext, 'profile', { memberId: people[0].id })).data.fees;
      await nav(page, 'Settings');
      const joining = page.getByLabel('One-time joining fee (₹)', { exact: true });
      const monthly = page.getByLabel('Monthly membership fee (₹)', { exact: true });
      await joining.waitFor();
      assert.equal(await joining.inputValue(), ''); assert.equal(await monthly.inputValue(), '');
      await joining.fill('777'); await monthly.fill('888');
      await page.getByRole('button', { name: 'Save settings', exact: true }).click();
      await page.getByText('Settings saved. Existing dues and receipts kept unchanged.', { exact: true }).waitFor();
      const after = (await query(ownerContext, 'profile', { memberId: people[0].id })).data.fees;
      assert.deepEqual(after.charges, before.charges); assert.deepEqual(after.payments, before.payments);
      await joining.fill(''); await monthly.fill('');
      await page.getByRole('button', { name: 'Save settings', exact: true }).click();
      await page.waitForResponse(response => response.url().includes('gym.saveSettings') && response.status() === 200);
      await page.screenshot({ path: path.join(output, 'settings.png'), fullPage: true });
      return 'Both initially blank; saving different fees left charges/payments identical. Restored fees to unset.';
    });
    await check('Administrator phone layout', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      await nav(page, 'Members');
      const widths = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
      assert.ok(widths.content <= widths.viewport, JSON.stringify(widths));
      await page.screenshot({ path: path.join(output, 'phone-members.png'), fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
      return widths;
    });
    const memberContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'UTC' });
    const memberPage = await memberContext.newPage(); memberPage.setDefaultTimeout(15000);
    memberPage.on('pageerror', error => results.pageErrors.push(String(error)));
    await check('Member login and HTTP privacy enforcement', async () => {
      await login(memberPage, 'Rahul · Member');
      const me = (await query(memberContext, 'session')).data;
      const priya = people.find(p => p.name === 'Priya Nair');
      assert.equal(me.role, 'member');
      assert.equal((await query(memberContext, 'profile', { memberId: priya.id })).status, 403);
      assert.equal((await query(memberContext, 'settings')).status, 403);
      assert.equal((await query(memberContext, 'members')).status, 403);
      assert.equal((await query(memberContext, 'profile', {})).data.person.name, 'Rahul Sharma');
      await memberPage.screenshot({ path: path.join(output, 'member-dashboard.png'), fullPage: true });
      return 'Own profile loads; another member, Settings, and member directory return HTTP 403.';
    });
    await check('Weekly weight editing updates one entry; one reading shows no monthly change', async () => {
      const before = (await query(memberContext, 'profile', {})).data;
      const existing = before.weights.find(w => w.measuredOn.startsWith(month));
      await nav(memberPage, 'My progress');
      await memberPage.getByRole('button', { name: 'Edit weigh-in', exact: true }).click();
      await memberPage.getByLabel('Body weight (kg)', { exact: true }).fill(String(Number(existing.kg) + 0.1));
      await memberPage.getByRole('button', { name: 'Save weight', exact: true }).click();
      await memberPage.getByRole('dialog').waitFor({ state: 'hidden' });
      const after = (await query(memberContext, 'profile', {})).data;
      assert.equal(after.weights.length, before.weights.length);
      assert.equal(after.weights.find(w => w.measuredOn.startsWith(month)).id, existing.id);
      assert.equal(await memberPage.getByText('At least two readings needed', { exact: true }).count(), 1);
      await memberPage.getByRole('button', { name: 'Edit weigh-in', exact: true }).click();
      await memberPage.getByLabel('Body weight (kg)', { exact: true }).fill(existing.kg);
      await memberPage.getByRole('button', { name: 'Save weight', exact: true }).click();
      await memberPage.getByRole('dialog').waitFor({ state: 'hidden' });
      return 'Weekly row count and row ID stayed unchanged; single-entry monthly delta is blank. Original sample weight restored.';
    });
    await check('Workout editing updates the PR', async () => {
      const before = (await query(memberContext, 'profile', {})).data;
      const log = before.workouts.find(w => w.exercise === 'Bench press' && w.performedOn.startsWith(month));
      await nav(memberPage, 'My workouts');
      await memberPage.locator('.gx-table tbody tr').filter({ hasText: 'Bench press' }).getByRole('button', { name: 'Edit workout', exact: true }).click();
      await memberPage.getByLabel('Repetitions per set', { exact: true }).fill(String(log.reps + 1));
      await memberPage.getByRole('button', { name: 'Save workout', exact: true }).click();
      await memberPage.getByRole('dialog').waitFor({ state: 'hidden' });
      const after = (await query(memberContext, 'profile', {})).data;
      assert.equal(after.prs.find(p => p.exercise === 'Bench press').reps, log.reps + 1);
      await memberPage.locator('.gx-table tbody tr').filter({ hasText: 'Bench press' }).getByRole('button', { name: 'Edit workout', exact: true }).click();
      await memberPage.getByLabel('Repetitions per set', { exact: true }).fill(String(log.reps));
      await memberPage.getByRole('button', { name: 'Save workout', exact: true }).click();
      await memberPage.getByRole('dialog').waitFor({ state: 'hidden' });
      await memberPage.screenshot({ path: path.join(output, 'workouts-prs.png'), fullPage: true });
      return 'Editing a saved workout changed its PR. Original sample repetitions restored.';
    });
    await check('Shared attendance leaderboard exposes only attendance fields', async () => {
      await nav(memberPage, 'Leaderboard');
      await memberPage.getByText('Attendance rankings', { exact: true }).waitFor();
      const board = (await query(memberContext, 'leaderboard', { month })).data;
      assert.equal(board.rows.length, 9);
      for (const row of board.rows) assert.deepEqual(Object.keys(row).sort(), ['memberId','name','days','eligible','percentage','rank'].sort());
      await memberPage.screenshot({ path: path.join(output, 'leaderboard.png'), fullPage: true });
      await memberPage.setViewportSize({ width: 390, height: 844 });
      const widths = await memberPage.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
      assert.ok(widths.content <= widths.viewport, JSON.stringify(widths));
      await memberPage.screenshot({ path: path.join(output, 'phone-leaderboard.png'), fullPage: true });
      return widths;
    });
    await check('Signing out clears private state before another member signs in', async () => {
      await logout(memberPage);
      await login(memberPage, 'Priya · Member');
      assert.equal((await query(memberContext, 'profile', {})).data.person.name, 'Priya Nair');
      await memberPage.getByText('Good to see you, Priya.', { exact: true }).waitFor();
      return 'Same browser switched accounts through sign-out; Priya gets her own profile.';
    });
    const deskContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const deskPage = await deskContext.newPage(); deskPage.setDefaultTimeout(15000);
    deskPage.on('pageerror', error => results.pageErrors.push(String(error)));
    await check('Front desk can use attendance but cannot access personal fitness or fees', async () => {
      await login(deskPage, 'Front desk');
      assert.equal((await query(deskContext, 'profile', { memberId: people[0].id })).status, 403);
      assert.equal((await query(deskContext, 'payments')).status, 403);
      const lookup = (await query(deskContext, 'members')).data;
      assert.ok(lookup.every(p => !p.kg && !p.workouts && p.firstDueOn === ''));
      await deskPage.getByRole('button', { name: 'Check in member', exact: true }).click();
      await deskPage.getByLabel('Search by name or phone', { exact: true }).fill('9876500001');
      await deskPage.getByRole('dialog').getByText('Rahul Sharma', { exact: true }).waitFor();
      await deskPage.getByRole('button', { name: 'Close dialog', exact: true }).click();
      await deskPage.screenshot({ path: path.join(output, 'front-desk-phone.png'), fullPage: true });
      return 'Phone lookup works; personal profile/payment endpoints return HTTP 403.';
    });
    await ownerContext.close(); await memberContext.close(); await deskContext.close();
  } finally { await browser.close(); fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2)); }
  console.log(JSON.stringify(results, null, 2));
  if (results.checks.some(check => check.status === 'failed') || results.pageErrors.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
