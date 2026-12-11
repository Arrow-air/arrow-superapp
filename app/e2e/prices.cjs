// ARROW and ETH at market prices (src/lib/prices.ts), against a built demo
// dist with both price APIs mocked (e2e/price-mocks.cjs): the market price
// and its source in the footer, the top bar's currency menu and the wallet
// drawer; the ETH quote at the live ETH price; a reload inside five minutes
// asks nobody; DefiLlama down, or unsure of ARROW, so GeckoTerminal; both
// down, so the last known price with its time; nothing at all, so the AIP-010
// policy rate, labelled; a refresh every five minutes, only while the tab is
// visible; a phone; and a live build (Supabase mocked) showing the same
// price. Shots to /tmp/price-shots. node e2e/prices.cjs
const { chromium } = require('playwright-core');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { fixedPrices, routePrices } = require('./price-mocks.cjs');
const PORT = 4326;
const LIVE_PORT = 4327;
const BASE = `http://localhost:${PORT}/#`;
const LIVE_DIST = '/tmp/price-live-dist';
const SHOTS = '/tmp/price-shots';
const KEY = 'arrow.prices.v1';
const MIN = 60_000;
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Polls from Node, so it works while the page's clock is faked.
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    try { if (await fn()) return true; } catch { /* not there yet */ }
    if (Date.now() > end) return false;
    await sleep(100);
  }
}
// Each server in its own process group, so stopping it stops vite too.
const serve = (args) => spawn('npx', ['vite', 'preview', ...args, '--strictPort'], { stdio: 'ignore', detached: true });
const stop = (srv) => { try { process.kill(-srv.pid, 'SIGTERM'); } catch { /* gone */ } };

// A sample wallet with 25,000 made-up ARROW, as the demo's "Link a sample wallet" makes.
const SAMPLE = JSON.stringify([{ address: '0x00000000000000000000000000000000000a770e', userId: 'me', linkedAt: '2026-12-06T00:00:00.000Z', message: '', signature: '', sample: 25000 }]);
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const footer = (p) => p.locator('[data-arrow-price]');
const footerText = async (p) => flat(await footer(p).innerText());
const title = (p) => footer(p).getAttribute('title');
const balance = async (p) => flat(await p.locator('.balance').innerText());
const wallet = (p) => p.getByRole('dialog', { name: 'Wallet' });
const total = async (p) => flat(await wallet(p).locator('.figure .big').innerText());
const line = async (p, what = '[data-price-line]') => flat(await p.locator(what).innerText());
const stored = async (p) => JSON.parse(await p.evaluate((k) => localStorage.getItem(k), KEY));
const errors = [];

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = serve(['--port', String(PORT)]);
  let liveSrv;
  await sleep(2000);
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  // A fresh browser profile on the demo build, with the sample wallet linked.
  async function open(state, { cache, width = 1440, height = 900, clock } = {}) {
    const ctx = await b.newContext({ viewport: { width, height } });
    const calls = await routePrices(ctx, state);
    await ctx.addInitScript(([wallets, key, cached]) => {
      if (sessionStorage.getItem('price-test-seeded')) return;
      sessionStorage.setItem('price-test-seeded', '1');
      localStorage.setItem('arrow-demo.wallets.v1', wallets);
      if (cached) localStorage.setItem(key, cached);
    }, [SAMPLE, KEY, cache ? JSON.stringify(cache) : null]);
    if (clock) await ctx.clock.install({ time: clock });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`${BASE}/quiver/overview/v1-1`);
    await footer(p).waitFor({ state: 'attached', timeout: 15000 });
    return { ctx, p, calls };
  }
  const openDrawer = async (p) => {
    await p.getByRole('button', { name: /Open wallet for/ }).click();
    await p.locator('[data-price-line]').waitFor();
    await sleep(700); // the slide-in
  };
  const drawerQuote = (p, q) => wallet(p).getByRole('radio', { name: q }).click();

  try {
    // The market price, from DefiLlama.
    const T = Date.now();
    const a = await open({ llama: { arrow: 0.105, eth: 1500, at: T - 3 * MIN }, gecko: { arrow: 0.5, eth: 9999 } });
    await until(async () => (await footerText(a.p)) === '$0.105');
    check((await footerText(a.p)) === '$0.105' && (await title(a.p)) === 'Market price $0.105 · DefiLlama · 3 min ago', 'the footer shows the market price, with its source and age on hover');
    check(a.calls.llama === 1 && a.calls.gecko === 0, 'DefiLlama answers, so GeckoTerminal is never asked');
    await a.p.locator('footer[aria-label="Status"]').screenshot({ path: `${SHOTS}/footer-market-1440.png` });
    check((await balance(a.p)).includes('25,000 Arrow ≈ $2,625.00'), 'the top bar values 25,000 Arrow at the market price ($2,625.00)');
    const kept = await stored(a.p);
    check(kept?.arrow?.usd === 0.105 && kept.arrow.source === 'DefiLlama' && Math.abs(kept.arrow.at - (T - 3 * MIN)) < 1000 && kept.eth?.usd === 1500, 'the prices are kept in this browser with their times');

    await a.p.locator('.balance').click();
    const menu = a.p.locator('.menu');
    await menu.waitFor();
    const menuText = flat(await menu.innerText());
    check(menuText.includes('$0.105 per Arrow') && menuText.includes('$1,500 per ETH') && (menuText.match(/DefiLlama · 3 min ago/g) ?? []).length === 2 && menuText.includes('Ξ1.75'), 'the currency menu names each price with its source and age; ETH is at the live ETH price');
    await a.p.screenshot({ path: `${SHOTS}/menu-1440.png` });
    await menu.getByRole('menuitemradio', { name: /^ETH/ }).click();
    check((await balance(a.p)).includes('≈ Ξ1.75'), 'in ETH, the top bar divides by the live ETH price (Ξ1.75)');

    await openDrawer(a.p);
    check((await line(a.p)) === 'Market price $0.105 · DefiLlama · 3 min ago', 'the wallet drawer says which price its total uses');
    check((await line(a.p, '[data-eth-line]')) === 'ETH $1,500 · DefiLlama · 3 min ago' && (await total(a.p)) === 'Ξ1.75', 'in ETH, the drawer names the ETH price it divides by');
    await a.p.screenshot({ path: `${SHOTS}/drawer-eth-1440.png` });
    await drawerQuote(a.p, 'USDC');
    const row = flat(await wallet(a.p).locator('.row-value').first().innerText());
    check((await total(a.p)) === '$2,625.00' && row === '$2,625.00' && !(await a.p.locator('[data-eth-line]').count()), 'in dollars, the total and the holding are $2,625.00, with no ETH line');
    await a.p.screenshot({ path: `${SHOTS}/drawer-1440.png` });
    await a.p.keyboard.press('Escape');

    await a.p.reload();
    await footer(a.p).waitFor({ state: 'attached' });
    await sleep(1000);
    check(a.calls.llama === 1 && (await footerText(a.p)) === '$0.105', 'a reload inside five minutes shows the kept price and asks nobody');
    await a.ctx.close();

    // DefiLlama down: GeckoTerminal, for both.
    const g = await open({ llama: 503, gecko: { arrow: 0.0987, eth: 1450 } });
    await until(async () => (await footerText(g.p)) === '$0.0987');
    check((await footerText(g.p)) === '$0.0987' && (await title(g.p)) === 'Market price $0.0987 · GeckoTerminal · just now', 'DefiLlama down: the price comes from GeckoTerminal, and says so');
    check(g.calls.llama === 1 && g.calls.gecko === 1 && (await balance(g.p)).includes('≈ $2,467.50'), 'one try each, and the top bar values the Arrow at it ($2,467.50)');
    await openDrawer(g.p);
    await drawerQuote(g.p, 'ETH');
    check((await line(g.p, '[data-eth-line]')) === 'ETH $1,450 · GeckoTerminal · just now' && (await total(g.p)) === 'Ξ1.7017', 'ETH comes from GeckoTerminal too (WETH), and the ETH total uses it');
    await g.ctx.close();

    // DefiLlama unsure of ARROW: ARROW from GeckoTerminal, ETH still from DefiLlama.
    const u = await open({ llama: { arrow: 0.3, eth: 1500, confidence: 0.5 }, gecko: { arrow: 0.0987, eth: 1450 } });
    await until(async () => (await footerText(u.p)) === '$0.0987');
    const mixed = await stored(u.p);
    check((await title(u.p)) === 'Market price $0.0987 · GeckoTerminal · just now' && mixed?.arrow?.source === 'GeckoTerminal' && mixed?.eth?.source === 'DefiLlama' && mixed.eth.usd === 1500, "DefiLlama's low confidence in ARROW sends ARROW to GeckoTerminal; ETH stays DefiLlama's");
    await u.ctx.close();

    // Both down, with prices kept from two hours ago.
    const old = T - 2 * 60 * MIN;
    const cache = { arrow: { usd: 0.11, source: 'DefiLlama', at: old - 5 * MIN, checkedAt: old }, eth: { usd: 1600, source: 'DefiLlama', at: old - 5 * MIN, checkedAt: old } };
    const c = await open({ llama: 503, gecko: 503 }, { cache });
    await until(async () => c.calls.gecko >= 1);
    await sleep(300);
    check((await footerText(c.p)) === '$0.11 2 h ago' && (await title(c.p)) === 'Last known price $0.11 · DefiLlama · 2 h ago', 'both down: the last known price, saying when it is from');
    await c.p.locator('footer[aria-label="Status"]').screenshot({ path: `${SHOTS}/footer-last-known-1440.png` });
    check((await balance(c.p)).includes('≈ $2,750.00') && (await stored(c.p))?.arrow?.usd === 0.11, 'the top bar uses it ($2,750.00), and the kept prices stay');
    await openDrawer(c.p);
    check((await line(c.p)) === 'Last known price $0.11 · DefiLlama · 2 h ago', 'the drawer says it is the last known price, and how old');
    await drawerQuote(c.p, 'ETH');
    check((await line(c.p, '[data-eth-line]')) === 'Last known ETH $1,600 · DefiLlama · 2 h ago' && (await total(c.p)) === 'Ξ1.7188', 'and the last known ETH price for the ETH total');
    await c.p.screenshot({ path: `${SHOTS}/drawer-last-known-1440.png` });
    await c.ctx.close();

    // Nothing at all: the AIP-010 policy rate, labelled.
    const n = await open({ llama: 503, gecko: 503 });
    await until(async () => n.calls.gecko >= 1);
    await sleep(300);
    check((await footerText(n.p)) === '$0.20 policy rate' && (await title(n.p)) === 'AIP-010 policy rate $0.20 · not a market price', 'no price anywhere: the footer shows the AIP-010 policy rate, labelled as such');
    check((await balance(n.p)).includes('≈ $5,000.00 policy rate'), 'the top bar values at the policy rate and says so');
    await n.p.locator('footer[aria-label="Status"]').screenshot({ path: `${SHOTS}/footer-policy-1440.png` });
    await n.p.locator('.balance').click();
    await n.p.locator('.menu').waitFor();
    await n.p.screenshot({ path: `${SHOTS}/menu-policy-1440.png`, clip: { x: 640, y: 0, width: 800, height: 140 } });
    await n.p.keyboard.press('Escape');
    await openDrawer(n.p);
    check((await line(n.p)) === 'AIP-010 policy rate $0.20 · not a market price' && (await total(n.p)) === '$5,000.00', 'the drawer says the total is at the policy rate, not a market price');
    await drawerQuote(n.p, 'ETH');
    check((await line(n.p, '[data-eth-line]')) === 'No ETH price yet' && (await total(n.p)) === '—', 'with no ETH price, nothing shows in ETH');
    check((await stored(n.p)) === null, 'and nothing is kept');
    await n.p.screenshot({ path: `${SHOTS}/drawer-policy-1440.png` });
    await n.ctx.close();

    // Every five minutes, only while the tab is visible.
    const T5 = Date.now();
    const st = { llama: { arrow: 0.105, eth: 1500, at: T5 - MIN }, gecko: 503 };
    const r = await open(st, { clock: T5 });
    await until(async () => (await footerText(r.p)) === '$0.105');
    check(r.calls.llama === 1, 'the clock faked: one call on load');
    st.llama = { arrow: 0.12, eth: 1550, at: T5 + 5 * MIN };
    const show = (state) => r.p.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await show('hidden');
    await r.p.clock.fastForward('06:00');
    await sleep(800);
    check(r.calls.llama === 1 && (await footerText(r.p)) === '$0.105', 'six minutes in a hidden tab: no call');
    await show('visible');
    await until(async () => (await footerText(r.p)) === '$0.12');
    check(r.calls.llama === 2 && (await footerText(r.p)) === '$0.12', 'visible again, past five minutes: it refreshes at once');
    st.llama = { arrow: 0.13, eth: 1600, at: T5 + 11 * MIN };
    await r.p.clock.fastForward('02:00');
    await sleep(800);
    check(r.calls.llama === 2, 'two minutes later: no call yet');
    await r.p.clock.fastForward('03:30');
    await until(async () => (await footerText(r.p)) === '$0.13');
    check(r.calls.llama === 3 && (await footerText(r.p)) === '$0.13', 'five minutes after the last: the next refresh');
    await r.ctx.close();

    // A phone: the footer price is hidden there; the drawer carries the line.
    const ph = await open({ llama: { arrow: 0.105, eth: 1500, at: Date.now() - 3 * MIN }, gecko: 503 }, { width: 390, height: 844 });
    await until(async () => (await stored(ph.p))?.arrow?.usd === 0.105);
    await openDrawer(ph.p);
    const lineBox = await ph.p.locator('[data-price-line]').boundingBox();
    const panelBox = await wallet(ph.p).boundingBox();
    check((await line(ph.p)) === 'Market price $0.105 · DefiLlama · 3 min ago' && lineBox && panelBox && lineBox.x + lineBox.width <= panelBox.x + panelBox.width + 1, 'at 390 px the drawer shows the price line, inside the panel');
    const over = await ph.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over <= 1, `no sideways scroll at 390 px (${over}px)`);
    await ph.p.screenshot({ path: `${SHOTS}/drawer-390.png` });
    await ph.ctx.close();

    // A live build (Supabase mocked, signed out): the same price, from the same place.
    const built = spawnSync('npx', ['vite', 'build', '--outDir', LIVE_DIST, '--emptyOutDir', '--logLevel', 'error'], {
      stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: 'https://mock.supabase.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock' },
    });
    check(built.status === 0, 'the live build builds');
    liveSrv = serve(['--outDir', LIVE_DIST, '--port', String(LIVE_PORT)]);
    await sleep(2000);
    const lc = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const lcalls = await routePrices(lc, { llama: { arrow: 0.105, eth: 1500, at: Date.now() - 3 * MIN }, gecko: 503 });
    await lc.route('https://mock.supabase.test/**', (route) => route.fulfill({ json: [] }));
    const lp = await lc.newPage();
    lp.on('pageerror', (e) => errors.push(String(e)));
    await lp.goto(`http://localhost:${LIVE_PORT}/#/quiver/overview/v1-1`);
    await footer(lp).waitFor({ state: 'attached', timeout: 15000 });
    await until(async () => (await footerText(lp)) === '$0.105');
    check((await footerText(lp)) === '$0.105' && (await title(lp)) === 'Market price $0.105 · DefiLlama · 3 min ago' && lcalls.llama === 1, 'a live build shows the same market price, with its source');
    check((await lp.getByRole('button', { name: 'Sign in', exact: true }).count()) === 1 && !(await lp.locator('.balance').count()), 'signed out on a live build, the top bar has Sign in and no balance');
    await lp.screenshot({ path: `${SHOTS}/live-1440.png` });
    await lc.close();

    // The hook every other suite uses: fixed prices answered inside the page, nothing sent to either host.
    fixedPrices(b);
    const fc = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const sent = [];
    fc.on('request', (req) => { if (/coins\.llama\.fi|api\.geckoterminal\.com/.test(req.url())) sent.push(req.url()); });
    const fp = await fc.newPage();
    fp.on('pageerror', (e) => errors.push(String(e)));
    await fp.goto(`${BASE}/quiver/overview/v1-1`);
    await footer(fp).waitFor({ state: 'attached', timeout: 15000 });
    await until(async () => (await footerText(fp)) === '$0.10');
    check((await footerText(fp)) === '$0.10' && (await title(fp)) === 'Market price $0.10 · DefiLlama · just now' && !sent.length, `fixedPrices, the other suites' hook: $0.10 from inside the page, no request to either host (${sent.length})`);
    await fc.close();

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    await b.close();
    stop(srv);
    if (liveSrv) stop(liveSrv);
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
