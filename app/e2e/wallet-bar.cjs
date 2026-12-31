// The wallet in the top bar on the live path (Thomas, Dec 7: the balance and the
// wallet drawer showed in the demo build but not on app.arrowair.com), against a
// Supabase mocked in the browser: signed in with a linked wallet, the balance at
// market price and the drawer (your account, a row per wallet, when it was
// linked, Link another wallet, Manage wallets, Etherscan, Sign out, and no demo
// placeholders); signed in without a wallet, no balance and Link a wallet;
// signed out, Sign in only; a phone. Builds its own copy with fake env vars into /tmp.
// node e2e/wallet-bar.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const PORT = 4332, ORIGIN = `http://localhost:${PORT}`;
const ADDR = '0x1234567890abcdef1234567890abcdef12345678';
const ARROW = 674195.76; // fixed prices: ARROW $0.10, so $67,419.58
let failed = 0; const check = (ok, w) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${w}`); if (!ok) failed++; };

(async () => {
  const built = spawnSync('npx', ['vite', 'build', '--outDir', '/tmp/walletbar-live-dist', '--emptyOutDir', '--logLevel', 'error'], {
    stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: 'https://mock.supabase.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock' },
  });
  if (built.status !== 0) throw new Error('build failed');
  const srv = spawn('npx', ['vite', 'preview', '--outDir', '/tmp/walletbar-live-dist', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((x) => fs.existsSync(x));
  const b = await chromium.launch({ executablePath: exe });
  fixedPrices(b);
  const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'maya@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'github' }, user_metadata: {}, created_at: '2026-11-11T00:00:00Z' };
  const session = () => ({ access_token: 'h.' + Buffer.from(JSON.stringify({ sub: USER.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).toString('base64url') + '.s', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
  const errors = [];

  // A browser context signed in through the GitHub round trip, with `links` as its linked wallets.
  async function signedIn(links, viewport = { width: 1440, height: 900 }) {
    const ctx = await b.newContext({ viewport });
    const state = { logout: 0 };
    await ctx.route('https://mock.supabase.test/**', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${ORIGIN}/?code=abc123` } });
      if (u.pathname === '/auth/v1/token') return route.fulfill({ json: session() });
      if (u.pathname === '/auth/v1/user') return route.fulfill({ json: USER });
      if (u.pathname === '/auth/v1/logout') { state.logout++; return route.fulfill({ status: 204, body: '' }); }
      if (u.pathname.startsWith('/rest/v1/rpc/')) {
        const fn = u.pathname.slice('/rest/v1/rpc/'.length);
        if (fn === 'sa_join') return route.fulfill({ json: { user_id: USER.id, display_name: 'mokafor', avatar_url: null, github: 'mokafor', role: 'lead' } });
        if (fn === 'sa_registry_claim') return route.fulfill({ json: { person_id: null, linked: false, how: null } });
        return route.fulfill({ json: null });
      }
      if (u.pathname === '/rest/v1/sa_wallet_links_public') return route.fulfill({ json: links });
      if (u.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] });
      return route.fulfill({ json: {} });
    });
    await ctx.route('https://score.snapshot.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: ARROW, vp_by_strategy: [600000, 70000, 4195.76], vp_state: 'final' } }) }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`${ORIGIN}/#/join`);
    await p.getByRole('button', { name: 'Continue with GitHub' }).click();
    await p.waitForSelector('section[data-step="interests"]', { timeout: 10000 });
    await p.goto(`${ORIGIN}/#/quiver/overview/v1-1`);
    await p.locator('[data-wallet-button]').waitFor({ timeout: 10000 });
    return { ctx, p, state };
  }

  try {
    // Signed in, one wallet linked.
    const link = { address: ADDR, user_id: USER.id, linked_at: '2026-12-07T15:11:48Z', message: '', signature: '' };
    const { ctx, p, state } = await signedIn([link]);
    const balance = p.getByRole('button', { name: /Arrow, worth about/ });
    await balance.waitFor({ timeout: 10000 });
    await p.waitForFunction(() => /674,196/.test(document.querySelector('.tbtn.balance')?.textContent ?? ''), null, { timeout: 10000 });
    const bt = (await balance.innerText()).replace(/\s+/g, ' ');
    check(/674,196 Arrow/.test(bt) && /\$67,419\.58/.test(bt), `the top bar shows the linked ARROW at market price (${bt})`);
    check((await p.locator('[data-wallet-button]').innerText()).includes('mokafor') && (await p.locator('.rolechip').innerText()).trim() === 'lead', 'your name and role sit beside it');
    await balance.click();
    check(await p.getByRole('menuitemradio', { name: /ETH/ }).count() > 0 || await p.getByText('ETH', { exact: true }).count() > 0, 'the balance opens the currency menu');
    await p.keyboard.press('Escape');

    await p.locator('[data-wallet-button]').click();
    const drawer = p.getByRole('dialog', { name: 'Wallet', exact: true });
    await drawer.waitFor({ timeout: 10000 });
    const dt = (await drawer.innerText()).replace(/\s+/g, ' ');
    fs.mkdirSync('/tmp/walletbar-shots', { recursive: true });
    await p.waitForTimeout(700);
    await p.screenshot({ path: '/tmp/walletbar-shots/drawer-1440.png' });
    check(/mokafor/.test(dt) && /Lead · 1 wallet linked/.test(dt), `the drawer names you: "Lead · 1 wallet linked" (${dt.slice(0, 90)})`);
    check(/\$67,419\.58/.test(dt), 'the drawer shows the total value');
    check(await drawer.locator(`[data-wallet="${ADDR}"]`).count() === 1 && /674,195\.76 Arrow/.test(dt), 'a row for the wallet with its ARROW');
    check((await drawer.locator(`[data-wallet="${ADDR}"] a`).getAttribute('href')) === `https://etherscan.io/address/${ADDR}`, 'the wallet row links to Etherscan');
    check(/Linked a wallet/.test(dt) && /Dec 7, 2026/.test(dt), 'recent activity lists the link with its date');
    for (const gone of ['Send', 'Receive', 'Swap', 'Settings', 'Disconnect']) {
      check(await drawer.getByRole('button', { name: gone, exact: true }).count() === 0, `no "${gone}" placeholder on the live drawer`);
    }
    check((await drawer.locator('[data-drawer-manage]').getAttribute('href')) === '#/you', 'Manage wallets leads to Your Arrow');
    check((await drawer.locator('[data-drawer-etherscan]').getAttribute('href')) === `https://etherscan.io/address/${ADDR}`, 'View on Etherscan opens the wallet');
    check(/maya@example\.com/.test(dt), 'the drawer shows the account email');
    check((await drawer.locator('[data-drawer-link-another]').innerText()).trim() === 'Link another wallet', 'it offers Link another wallet');
    await drawer.locator('[data-drawer-link-another]').click();
    await p.waitForTimeout(400);
    await p.locator('[data-link-dialog]').waitFor({ timeout: 10000 });
    const drawerGone = await drawer.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false); // it slides out over 500 ms
    check(await p.locator('[data-link-dialog]').isVisible() && drawerGone, 'Link another wallet closes the drawer and opens the link dialog');
    await p.locator('[data-link-dialog] button.close').click();
    await p.locator('[data-link-dialog]').waitFor({ state: 'hidden', timeout: 5000 });

    // Sign out from the drawer.
    await p.locator('[data-wallet-button]').click();
    await drawer.waitFor({ timeout: 10000 });
    await drawer.locator('[data-sign-out]').click();
    await drawer.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    await p.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 10000 });
    check(state.logout === 1 && await p.locator('[data-wallet-button]').count() === 0, 'Sign out signs you out; the top bar offers Sign in');
    await ctx.close();

    // Signed in, no wallet.
    const none = await signedIn([]);
    await none.p.waitForTimeout(800);
    check(await none.p.getByRole('button', { name: /Arrow, worth about/ }).count() === 0, 'with no wallet linked, no balance in the top bar');
    await none.p.locator('[data-wallet-button]').click();
    const d2 = none.p.getByRole('dialog', { name: 'Wallet', exact: true });
    await d2.waitFor({ timeout: 10000 });
    const d2t = (await d2.innerText()).replace(/\s+/g, ' ');
    check(/Lead · no wallet linked yet/.test(d2t) && /No wallet linked yet\./.test(d2t), 'the drawer says no wallet is linked yet');
    check((await d2.locator('[data-drawer-link-another]').innerText()).trim() === 'Link a wallet' && await d2.locator('[data-drawer-link]').count() === 1, 'and offers Link a wallet');
    check(await d2.locator('[data-drawer-etherscan]').count() === 0, 'no Etherscan link without a wallet');
    await none.ctx.close();

    // Signed out.
    const out = await b.newContext();
    await out.route('https://mock.supabase.test/**', (r) => r.fulfill({ json: [] }));
    const po = await out.newPage();
    await po.goto(`${ORIGIN}/#/quiver/overview/v1-1`);
    await po.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 10000 });
    check(await po.locator('[data-wallet-button]').count() === 0 && await po.getByRole('button', { name: /Arrow, worth about/ }).count() === 0, 'signed out: Sign in only, no wallet');
    await out.close();

    // A phone, signed in with the wallet.
    const ph = await signedIn([link], { width: 390, height: 844 });
    await ph.p.waitForTimeout(800);
    check(await ph.p.locator('[data-wallet-button]').isVisible(), 'on a phone your avatar opens the wallet');
    check((await ph.p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'on a phone the top bar fits the screen');
    await ph.p.locator('[data-wallet-button]').click();
    await ph.p.getByRole('dialog', { name: 'Wallet', exact: true }).waitFor({ timeout: 10000 });
    fs.mkdirSync('/tmp/walletbar-shots', { recursive: true });
    await ph.p.waitForTimeout(700); // the drawer slides in over 500 ms
    await ph.p.screenshot({ path: '/tmp/walletbar-shots/drawer-390.png' });
    await ph.ctx.close();

    check(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ''}`);
  } catch (e) {
    check(false, `threw: ${String(e).slice(0, 300)}`);
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
