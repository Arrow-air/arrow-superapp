// Getting back from the Contributor Dashboard (Your Arrow) and Join, which sit
// outside the workspaces (Thomas, Dec 7: "when I click in to the contributor
// dashboard, there is no easy way to get back to the main app view"): the bar
// on top leads back to the workspace page you came from, the dashboard button
// does too while you're on it, a reload keeps it, a first visit falls back to
// Quiver, and a phone fits. Demo build. Shots to /tmp/nav-shots.
// node e2e/nav.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const PORT = 4331;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/nav-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const hashPath = (p) => decodeURIComponent(new URL(p.url()).hash.replace(/^#/, ''));

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const b = await chromium.launch({ executablePath: exe });
  fixedPrices(b);
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    const back = p.locator('[data-back-to-workspace]');
    const dash = p.locator('[data-dashboard-button]');

    // From the DAO, into the dashboard and back with the bar.
    await p.goto(`${BASE}/dao/proposals`);
    await p.locator('[data-proposal]').first().waitFor({ timeout: 10000 });
    check(!(await back.count()), 'a workspace page has no back bar');
    await dash.click();
    await p.waitForURL(/#\/you$/, { timeout: 10000 });
    await back.waitFor({ timeout: 10000 });
    check((await back.innerText()).trim() === 'Back to Arrow DAO', `the dashboard offers "Back to Arrow DAO" (${(await back.innerText()).trim()})`);
    check((await dash.getAttribute('aria-current')) === 'page', 'the dashboard button shows it is the page on screen');
    check((await dash.getAttribute('aria-label')) === 'Back to Arrow DAO', 'on the dashboard, its button says it leads back');
    await p.screenshot({ path: `${SHOTS}/you-1440.png` });
    await back.click();
    await p.waitForURL(/#\/dao\/proposals$/, { timeout: 10000 });
    check(hashPath(p) === '/dao/proposals', 'the bar leads back to the proposals');

    // From a Quiver page, in by the button and out by the same button.
    await p.goto(`${BASE}/quiver/overview/v1-1`);
    await p.waitForTimeout(800);
    const from = hashPath(p);
    await dash.click();
    await p.waitForURL(/#\/you$/, { timeout: 10000 });
    check((await back.innerText()).trim() === 'Back to Quiver', 'from Quiver, the bar says "Back to Quiver"');
    await dash.click();
    await p.waitForURL((u) => !u.hash.endsWith('/you'), { timeout: 10000 });
    check(hashPath(p) === from, `pressing the dashboard button again goes back where you were (${hashPath(p)})`);
    check((await dash.getAttribute('aria-label')) === 'Contributor Dashboard', 'off the dashboard, the button is the dashboard again');

    // A reload on the dashboard still knows where you came from.
    await dash.click();
    await p.waitForURL(/#\/you$/, { timeout: 10000 });
    await p.reload();
    await back.waitFor({ timeout: 10000 });
    check((await back.innerText()).trim() === 'Back to Quiver', 'after a reload the bar still says "Back to Quiver"');

    // Join has no sidebar (one question at a time); the top bar has just a way out.
    await p.goto(`${BASE}/join`);
    await p.waitForSelector('section[data-step]', { timeout: 10000 });
    check(!(await back.isVisible()) && !(await dash.count()) && await p.locator('[data-leave]').isVisible(), 'Join has no navigation, just a way out in the top bar');
    await ctx.close();

    // A first visit straight to the dashboard falls back to Quiver's home.
    const fresh = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const f = await fresh.newPage();
    await f.goto(`${BASE}/you`);
    const fb = f.locator('[data-back-to-workspace]');
    await fb.waitFor({ timeout: 10000 });
    check((await fb.innerText()).trim() === 'Back to Quiver', 'a first visit offers "Back to Quiver"');
    await fb.click();
    await f.waitForURL(/#\/quiver\//, { timeout: 10000 });
    check(/^\/quiver\//.test(hashPath(f)), `and it leads to Quiver (${hashPath(f)})`);
    await fresh.close();

    // A phone: the bar shows and nothing runs off the side.
    const phone = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const ph = await phone.newPage();
    await ph.goto(`${BASE}/dao/proposals`);
    await ph.waitForTimeout(800);
    await ph.goto(`${BASE}/you`);
    await ph.locator('[data-back-to-workspace]').waitFor({ timeout: 10000 });
    check(await ph.locator('[data-back-to-workspace]').isVisible(), 'on a phone the bar shows');
    check((await ph.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'on a phone the dashboard fits the screen');
    await ph.screenshot({ path: `${SHOTS}/you-390.png` });
    await phone.close();

    check(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ''}`);
  } catch (e) {
    check(false, `threw: ${String(e).slice(0, 200)}`);
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
