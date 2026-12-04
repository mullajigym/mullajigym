// Read-only browser checks for the clean app. Credentials are supplied by the
// operator's environment; this script never creates members or sample data.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.GYMFLOW_QA_URL || 'http://127.0.0.1:3000';
const password = process.env.GYMFLOW_QA_PASSWORD;
if (!password) throw new Error('Set GYMFLOW_QA_PASSWORD to the existing administrator password.');
const result = { checks: [], pageErrors: [] };
async function query(context, name, input) {
  const response = await context.request.get(`${base}/api/trpc/gym.${name}` + (input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`));
  assert.equal(response.status(), 200, name);
  return (await response.json()).result.data.json;
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => result.pageErrors.push(String(error)));
    await page.goto(base);
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(await page.locator('.gx-demo-accounts').count(), 0);
    assert.equal(await page.getByText('LOCAL PREVIEW · SAMPLE RECORDS', { exact: true }).count(), 0);
    await page.getByLabel('Login', { exact: true }).fill('admin@gymflow.local');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByText('Members to follow up', { exact: true }).waitFor();
    result.checks.push('Administrator sign-in works; demo login choices removed');
    const month = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);
    const [members, payments, attendance, board, community, settings, shell] = await Promise.all([
      query(context, 'members'), query(context, 'payments'), query(context, 'attendance', { month }), query(context, 'leaderboard', { month }), query(context, 'communityTraining', { month }), query(context, 'settings'), query(context, 'shell'),
    ]);
    assert.equal(members.length, 0); assert.equal(payments.length, 0); assert.equal(attendance.length, 0); assert.equal(board.rows.length, 0); assert.equal(community.members.length, 0);
    assert.equal(settings.joiningFee, null); assert.equal(settings.monthlyFee, null); assert.equal(settings.gymName, 'Mulla ji gym'); assert.equal(shell.inside, 0); assert.equal(shell.preview, false);
    result.checks.push('Live API has zero members, payments, attendance and shared records; fees unset');
    await page.screenshot({ path: '.local/preview-checks/fresh-dashboard.png', fullPage: true, animations: 'disabled' });
    const nav = label => page.locator('.gf-sidebar .gf-nav').getByRole('button', { name: label, exact: true }).click();
    await nav('Members');
    await page.getByText('No members yet. Add your first member to get started.', { exact: true }).waitFor();
    assert.equal(await page.locator('.gx-table tbody tr').count(), 0);
    await page.getByRole('button', { name: 'Add member', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    assert.equal(await page.getByRole('dialog').getByLabel('Full name', { exact: true }).inputValue(), '');
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    result.checks.push('Empty member directory and blank registration form work');
    await nav('Fees & payments');
    const joining = page.getByLabel('Fixed joining fee (₹)', { exact: false });
    const monthly = page.getByLabel('Monthly fee (₹)', { exact: false });
    await joining.waitFor(); assert.equal(await joining.inputValue(), ''); assert.equal(await monthly.inputValue(), '');
    await page.getByText('No members have fees due right now.', { exact: true }).waitFor();
    assert.equal(await page.locator('.gx-table tbody tr').count(), 0);
    result.checks.push('Fee setup is blank and dues/payment tables are empty');
    await nav('Leaderboard');
    await page.getByText('No eligible attendance records for this month.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Workouts & PRs', exact: true }).click();
    await page.getByText('No members have joined yet.', { exact: true }).waitFor();
    assert.equal(await page.locator('.gc-member-card').count(), 0);
    await nav('Training & progress');
    await page.getByText('Add your first member to view personal records.', { exact: true }).waitFor();
    await nav('Reports');
    await page.getByText('Add your first member to view personal records.', { exact: true }).waitFor();
    await nav('Income & expenses');
    await page.getByText('Expense tracking is not connected yet.', { exact: true }).waitFor();
    assert.equal(await page.getByText('₹24,500', { exact: true }).count(), 0);
    result.checks.push('Leaderboard, progress, reports and finance show genuine empty states');
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    await nav('Members');
    await page.screenshot({ path: '.local/preview-checks/fresh-members-phone.png', fullPage: true, animations: 'disabled' });
    const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(widths.document <= widths.viewport, JSON.stringify(widths));
    result.checks.push('Phone navigation, empty member screen and sidebar controls work');
    await page.locator('.gf-topbar').getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.deepEqual(result.pageErrors, []);
    await context.close();
  } finally {
    await browser.close();
    fs.writeFileSync('.local/preview-checks/fresh-start-results.json', JSON.stringify(result, null, 2));
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
