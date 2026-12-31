// Linking wallets in the demo build: Your ARROW on Your Arrow, the link
// dialog with a browser wallet (a mock EIP-1193 / EIP-6963 wallet whose
// signatures are real, made in Node with viem), the sign-it-elsewhere path,
// a wrong signature, a declined request, a smart-contract wallet's signature,
// a sample wallet, the evidence check, unlinking, Link another wallet, the
// balance in the top bar and the drawer, Snapshot's scorer (mocked) failing,
// reload, Reset demo, and a phone. Finding wallets: one that announces itself
// late, several sharing window.ethereum (its providers list, named by their
// flags), ethereum#initialized, Look again, and the hint when none answers
// (on https, and not). No WalletConnect without a project ID (it has its own
// suite, e2e/wallet-connect.cjs). Screenshots to /tmp/wallet-shots.
// node e2e/wallet.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
const PORT = 4319;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/wallet-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

const browserKey = privateKeyToAccount(generatePrivateKey());
const coldKey = privateKeyToAccount(generatePrivateKey());
const otherKey = privateKeyToAccount(generatePrivateKey());
const POWER = { [browserKey.address.toLowerCase()]: [12000, 300, 45.67], [coldKey.address.toLowerCase()]: [0, 2500, 0] };
const scorerCalls = [];

async function setup(context, { scorerDown = false } = {}) {
  await context.exposeFunction('__testSign', async (hex) => browserKey.signMessage({ message: Buffer.from(hex.slice(2), 'hex').toString('utf8') }));
  await context.addInitScript((address) => {
    const provider = {
      async request({ method, params }) {
        if (window.__walletDecline) throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
        // A smart-contract wallet answers with an EIP-6492 signature, not 65 bytes.
        if (method === 'personal_sign' && window.__walletSmart) return `0x${'ab'.repeat(200)}${'6492'.repeat(16)}`;
        if (method === 'personal_sign') return window.__testSign(params[0]);
        throw new Error(`unsupported ${method}`);
      },
    };
    window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
      detail: Object.freeze({ info: { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'test.wallet' }, provider }),
    })));
  }, browserKey.address);
  await context.route('https://score.snapshot.org/**', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    scorerCalls.push(body);
    if (scorerDown) return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: 'down' });
    const parts = POWER[(body.params?.address ?? '').toLowerCase()] ?? [0, 0, 0];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: parts.reduce((a, b) => a + b, 0), vp_by_strategy: parts, vp_state: 'pending' } }) });
  });
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await setup(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());
    const card = p.locator('[data-wallets]');
    const dlg = p.locator('[data-link-dialog]');

    await p.goto(`${BASE}/you`);
    await card.waitFor({ timeout: 15000 });
    check((await card.innerText()).includes('Your ARROW') && (await card.locator('[data-no-wallets]').count()) === 1, 'Your Arrow shows Your ARROW, with no wallet yet');
    check((await card.locator('[data-link-wallet]').innerText()) === 'Link a wallet' && (await card.innerText()).includes('Link a wallet so its ARROW counts in votes') && !(await card.locator('[data-wallets-rule] ul').isVisible()), 'no wallet yet: one line and Link a wallet, with the rules folded away');

    // A browser wallet: one signature.
    await card.locator('[data-link-wallet]').click();
    await dlg.waitFor();
    await dlg.locator('[data-wallet-option="Test Wallet"]').waitFor({ timeout: 5000 });
    check(true, 'the dialog finds the browser wallet (EIP-6963)');
    check((await dlg.locator('h2').innerText()) === 'Link a wallet' && (await dlg.locator('[data-walletconnect]').count()) === 0 && !(await dlg.innerText()).includes('WalletConnect'), 'a build without a WalletConnect project ID offers no WalletConnect');
    await p.screenshot({ path: `${SHOTS}/dialog-1440.png` });
    await dlg.locator('[data-wallet-option="Test Wallet"]').click();
    await dlg.locator('[data-linked]').waitFor({ timeout: 10000 });
    check((await dlg.locator('[data-linked]').innerText()).includes(`${browserKey.address.slice(0, 6).toLowerCase()}`), 'it links the wallet with one signature');
    await p.screenshot({ path: `${SHOTS}/linked-dialog-1440.png` });
    await dlg.getByRole('button', { name: 'Done' }).click();
    const row = card.locator(`[data-wallet="${browserKey.address.toLowerCase()}"]`);
    await p.waitForFunction(() => /12,346 ARROW/.test(document.querySelector('[data-wallets]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check((await row.innerText()).includes('12,346 ARROW'), "the card shows the wallet's ARROW as Snapshot counts it");
    const call = scorerCalls.find((c) => (c.params?.address ?? '').toLowerCase() === browserKey.address.toLowerCase());
    check(call?.method === 'get_vp' && call.params.space === 'arrowair.eth' && call.params.strategies.length === 3 && call.params.strategies[2].name === 'arrow-vesting', "Snapshot's scorer is asked with the arrowair.eth space's three strategies");
    check((await p.locator('.balance').innerText()).includes('12,346'), 'the top bar shows the linked ARROW');
    await card.locator('[data-wallets-rule] summary').click();
    const rule = await card.locator('[data-wallets-rule]').innerText();
    check((await card.locator('[data-link-wallet]').innerText()) === 'Link another wallet' && rule.includes('one account at a time') && rule.includes('its own signature'), `one linked: the button reads Link another wallet, and the card says a wallet belongs to one account at a time (${rule})`);
    await row.locator('.wrow').click();
    const det = await row.innerText();
    check(/Ethereum\s*12,000/.test(det) && /Optimism\s*300/.test(det) && /Vesting\s*45\.67/.test(det), 'by chain: Ethereum, Optimism, vesting');
    await row.locator('summary').click();
    const msg = await row.locator('[data-signed-message]').innerText();
    check(msg.includes(`localhost:${PORT} wants you to sign in with your Ethereum account`) && /Link this wallet's ARROW to the Arrow account of the demo visitor\. Code arrow-link-[0-9a-f]{24}/.test(msg), 'the signed message names the account and carries the code');
    await row.locator('[data-check-signature]').click();
    await row.locator('[data-signature-ok]').waitFor({ timeout: 5000 });
    check(true, 'anyone can check the signature: it checks out');
    await p.screenshot({ path: `${SHOTS}/card-1440.png`, fullPage: true });

    // A wallet that isn't in this browser: sign elsewhere, paste the signature.
    await card.locator('[data-link-wallet]').click();
    check((await dlg.locator('h2').innerText()) === 'Link another wallet', 'the dialog says Link another wallet too');
    await dlg.locator('[data-elsewhere]').click();
    await dlg.getByLabel('Wallet address').fill('0x1234');
    await dlg.getByRole('button', { name: 'Make the message' }).click();
    check((await dlg.locator('[data-link-error]').innerText()).includes("isn't an Ethereum address"), 'a bad address is refused');
    await dlg.getByLabel('Wallet address').fill(coldKey.address.toLowerCase());
    await dlg.getByRole('button', { name: 'Make the message' }).click();
    const cold = await dlg.locator('[data-elsewhere-message]').innerText();
    check(cold.includes(coldKey.address) && /Code arrow-link-[0-9a-f]{24}/.test(cold) && /\d:\d\d left/.test(await dlg.innerText()), 'it shows the message to sign there, with ten minutes on the clock');
    await dlg.getByLabel('Signature').fill(await otherKey.signMessage({ message: cold }));
    await dlg.getByRole('button', { name: 'Link it' }).click();
    await dlg.locator('[data-link-error]').waitFor();
    check((await dlg.locator('[data-link-error]').innerText()).includes("doesn't come from the wallet the message names"), "a signature by another wallet is refused");
    await dlg.getByLabel('Signature').fill(await coldKey.signMessage({ message: cold }));
    await dlg.getByRole('button', { name: 'Link it' }).click();
    await dlg.locator('[data-linked]').waitFor({ timeout: 10000 });
    check(true, 'the right signature, pasted, links it');
    await dlg.getByRole('button', { name: 'Done' }).click();
    await p.waitForFunction(() => /14,846/.test(document.querySelector('[data-arrow-total]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check((await card.locator('[data-arrow-total]').innerText()).includes('14,846') && (await card.locator('[data-wallet]').count()) === 2, 'two wallets, and the total adds them');

    // A declined request links nothing.
    await p.evaluate(() => { window.__walletDecline = true; });
    await card.locator('[data-link-wallet]').click();
    await dlg.locator('[data-wallet-option="Test Wallet"]').click();
    await dlg.locator('[data-link-error]').waitFor();
    check((await dlg.locator('[data-link-error]').innerText()).includes('The wallet declined. Nothing was linked.'), 'a declined signature says nothing was linked');
    await p.evaluate(() => { window.__walletDecline = false; });

    // A smart-contract wallet's signature: GoTrue can't check it, so it can't link yet.
    await p.evaluate(() => { window.__walletSmart = true; });
    await dlg.locator('[data-wallet-option="Test Wallet"]').click();
    await p.waitForFunction(() => /smart-contract wallet/.test(document.querySelector('[data-link-error]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
    check((await dlg.locator('[data-link-error]').innerText()).includes("This is a smart-contract wallet (a Safe, Coinbase Smart Wallet or the like). Arrow can only check ordinary signatures for now, so this kind of wallet can't link or sign in yet.") && (await card.locator('[data-wallet]').count()) === 2, 'a smart-contract wallet (EIP-6492 signature) is told plainly it can\'t link yet; nothing linked');
    await p.evaluate(() => { window.__walletSmart = false; });

    // A sample wallet, for the demo.
    await dlg.locator('[data-sample-wallet]').click();
    await dlg.locator('[data-linked]').waitFor({ timeout: 10000 });
    await dlg.getByRole('button', { name: 'Done' }).click();
    const sampleRow = card.locator('[data-wallet]').nth(2);
    check((await sampleRow.innerText()).includes('25,000 ARROW') && (await sampleRow.innerText()).includes('sample'), 'a sample wallet shows its made-up 25,000 ARROW, marked sample');
    const before = scorerCalls.length;

    // Reload: the links stay; unlink one.
    await p.reload();
    await card.waitFor();
    await p.waitForTimeout(500);
    check((await card.locator('[data-wallet]').count()) === 3, 'the links survive a reload');
    check(scorerCalls.length <= before + 2, "sample wallets never ask Snapshot's scorer");
    const coldRow = card.locator(`[data-wallet="${coldKey.address.toLowerCase()}"]`);
    await coldRow.locator('.wrow').click();
    await coldRow.locator('[data-unlink]').click();
    await p.waitForTimeout(300);
    check((await card.locator('[data-wallet]').count()) === 2 && !(await card.locator(`[data-wallet="${coldKey.address.toLowerCase()}"]`).count()), 'Unlink removes it');

    // The drawer.
    await p.goto(`${BASE}/quiver/overview/v1-1`);
    await p.getByRole('button', { name: /Open wallet for/ }).click();
    await p.waitForTimeout(300);
    const drawer = await p.locator('body').innerText();
    check(drawer.includes('2 wallets linked') && /37,345\.67 Arrow/.test(drawer), `the drawer lists the linked wallets and their ARROW`);
    await p.keyboard.press('Escape');

    // Reset demo forgets them.
    await p.getByRole('button', { name: /^Demo/ }).click();
    await p.getByRole('button', { name: 'Reset demo' }).click();
    await p.waitForTimeout(300);
    await p.goto(`${BASE}/you`);
    await card.waitFor();
    check((await card.locator('[data-no-wallets]').count()) === 1, 'Reset demo forgets the wallets');
    await ctx.close();

    // Snapshot's scorer down: the wallet still links, its ARROW says it couldn't be read.
    const down = await b.newContext({ viewport: { width: 390, height: 844 } });
    await setup(down, { scorerDown: true });
    const q = await down.newPage();
    q.on('pageerror', (e) => errors.push(String(e)));
    await q.goto(`${BASE}/you`);
    await q.locator('[data-wallets]').waitFor({ timeout: 15000 });
    await q.locator('[data-link-wallet]').click();
    await q.locator('[data-wallet-option="Test Wallet"]').click();
    await q.locator('[data-linked]').waitFor({ timeout: 10000 });
    await q.screenshot({ path: `${SHOTS}/linked-dialog-390.png` });
    const over1 = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await q.getByRole('button', { name: 'Done' }).click();
    await q.waitForTimeout(800);
    check((await q.locator('[data-wallets]').innerText()).includes("Couldn't read"), "with Snapshot's scorer down, the ARROW says it couldn't be read");
    const over2 = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over1 <= 1 && over2 <= 1, `no sideways scroll at 390 px (${over1}px, ${over2}px)`);
    await q.screenshot({ path: `${SHOTS}/card-390.png`, fullPage: true });
    await down.close();

    // Finding wallets. One that announces itself late, while the dialog is open.
    const late = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await setup(late);
    await late.addInitScript(() => {
      // A second wallet that loads late: it answers nothing until it announces itself.
      let ready = false;
      const provider = { async request({ method, params }) {
        if (method === 'eth_requestAccounts') return [window.__lateAddress];
        if (method === 'personal_sign') return window.__lateSign(params[0]);
        throw new Error(`unsupported ${method}`);
      } };
      const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'late-wallet', name: 'Late Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'late.wallet' }, provider }) }));
      window.addEventListener('eip6963:requestProvider', () => { if (ready) announce(); });
      window.__announceLate = () => { ready = true; announce(); };
    });
    await late.exposeFunction('__lateSign', async (hex) => otherKey.signMessage({ message: { raw: hex } }));
    await late.addInitScript((a) => { window.__lateAddress = a; }, otherKey.address);
    const l = await late.newPage();
    l.on('pageerror', (e) => errors.push(String(e)));
    await l.goto(`${BASE}/you`);
    await l.locator('[data-link-wallet]').click();
    await l.locator('[data-wallet-option="Test Wallet"]').waitFor({ timeout: 5000 });
    await l.waitForTimeout(700);
    check((await l.locator('[data-wallet-option]').count()) === 1, 'at first only the wallet that answered is listed');
    await l.evaluate(() => window.__announceLate());
    await l.locator('[data-wallet-option="Late Wallet"]').waitFor({ timeout: 3000 }).catch(() => {});
    check((await l.locator('[data-wallet-option="Late Wallet"]').count()) === 1, 'a wallet that announces itself late appears without reopening the dialog');
    await l.locator('[data-wallet-option="Late Wallet"]').click();
    await l.locator('[data-linked]').waitFor({ timeout: 10000 }).catch(() => {});
    check((await l.locator('[data-linked]').innerText().catch(() => '')).includes(otherKey.address.slice(0, 6).toLowerCase()), 'and it links');
    await late.close();

    // Several wallets sharing window.ethereum (its providers list), none of them EIP-6963.
    const keys = { coinbase: privateKeyToAccount(generatePrivateKey()), rabby: privateKeyToAccount(generatePrivateKey()), metamask: privateKeyToAccount(generatePrivateKey()) };
    const multi = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await multi.exposeFunction('__multiSign', async (who, hex) => keys[who].signMessage({ message: { raw: hex } }));
    await multi.addInitScript((addrs) => {
      const make = (who, flags) => ({ ...flags, async request({ method, params }) {
        if (method === 'eth_requestAccounts') return [addrs[who]];
        if (method === 'personal_sign') return window.__multiSign(who, params[0]);
        throw new Error(`unsupported ${method}`);
      } });
      const providers = [make('coinbase', { isCoinbaseWallet: true }), make('rabby', { isRabby: true, isMetaMask: true }), make('metamask', { isMetaMask: true })];
      window.ethereum = { ...providers[2], providers };
    }, Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.address])));
    await multi.route('https://score.snapshot.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: 0, vp_by_strategy: [0, 0, 0], vp_state: 'pending' } }) }));
    const m = await multi.newPage();
    m.on('pageerror', (e) => errors.push(String(e)));
    await m.goto(`${BASE}/you`);
    await m.locator('[data-link-wallet]').click();
    await m.locator('[data-wallet-option]').first().waitFor({ timeout: 5000 });
    const names = await m.locator('[data-wallet-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wallet-option')));
    check(names.join(',') === 'Coinbase Wallet,Rabby,MetaMask', `each wallet in window.ethereum.providers is listed, named by its flags, Rabby not taken for MetaMask (${names.join(', ')})`);
    await m.locator('[data-wallet-option="Rabby"]').click();
    await m.locator('[data-linked]').waitFor({ timeout: 10000 }).catch(() => {});
    check((await m.locator('[data-linked]').innerText().catch(() => '')).includes(keys.rabby.address.slice(0, 6).toLowerCase()), 'the wallet picked is the one that signs');
    await multi.close();

    // No wallet: a hint and Look again; window.ethereum arriving later, with ethereum#initialized or without.
    const none = await b.newContext({ viewport: { width: 390, height: 844 } });
    await none.exposeFunction('__noneSign', async (hex) => coldKey.signMessage({ message: { raw: hex } }));
    const n = await none.newPage();
    n.on('pageerror', (e) => errors.push(String(e)));
    await n.goto(`${BASE}/you`);
    await n.locator('[data-link-wallet]').click();
    await n.locator('[data-no-browser-wallet]').waitFor({ timeout: 5000 });
    const hint = await n.locator('[data-no-browser-wallet]').innerText();
    check(hint.includes("No wallet in this browser. Check that the wallet's extension is allowed on this site.") && hint.includes('Look again'), `no wallet: check the extension is allowed on this site, and Look again (${hint})`);
    await n.screenshot({ path: `${SHOTS}/no-wallet-390.png` });
    await n.evaluate((a) => {
      window.ethereum = { isBraveWallet: true, isMetaMask: true, async request({ method, params }) { if (method === 'eth_requestAccounts') return [a]; if (method === 'personal_sign') return window.__noneSign(params[0]); throw new Error(method); } };
      window.dispatchEvent(new Event('ethereum#initialized'));
    }, coldKey.address);
    await n.locator('[data-wallet-option="Brave Wallet"]').waitFor({ timeout: 3000 }).catch(() => {});
    check((await n.locator('[data-wallet-option="Brave Wallet"]').count()) === 1, 'a wallet injected later shows on ethereum#initialized, named Brave Wallet, not MetaMask');
    await n.locator('[data-link-dialog] .close').click();
    await n.evaluate(() => { delete window.ethereum; });
    await n.locator('[data-link-wallet]').click();
    await n.locator('[data-no-browser-wallet]').waitFor({ timeout: 5000 });
    await n.evaluate(() => { window.ethereum = { isMetaMask: true, async request() { return []; } }; });
    await n.locator('[data-look-again]').click();
    await n.locator('[data-wallet-option="MetaMask"]').waitFor({ timeout: 3000 }).catch(() => {});
    check((await n.locator('[data-wallet-option="MetaMask"]').count()) === 1 && !(await n.locator('[data-no-browser-wallet]').count()), 'Look again finds a wallet that arrived without a word');
    await none.close();

    // Not on https: some wallets only connect to https pages.
    const insecure = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await insecure.addInitScript(() => { Object.defineProperty(window, 'isSecureContext', { get: () => false }); });
    const s = await insecure.newPage();
    s.on('pageerror', (e) => errors.push(String(e)));
    await s.goto(`${BASE}/you`);
    await s.locator('[data-link-wallet]').click();
    await s.locator('[data-no-browser-wallet]').waitFor({ timeout: 5000 });
    check((await s.locator('[data-no-browser-wallet]').innerText()).includes("This page isn't on https, and some wallets only connect to https pages."), 'on a page that isn\'t https, the hint says so');
    await insecure.close();

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
