// WalletConnect, in builds of its own: the demo with a WalletConnect project
// ID and the e2e stand-in for its provider (VITE_E2E_WALLETCONNECT=1,
// src/modules/wallet/walletconnect-e2e.ts: no relay and no QR code; its
// wallet signs in Node with viem, so the signatures are real), then the same
// against a Supabase mocked in the browser with Sign in with a linked wallet
// on. The demo: the option beside a browser wallet, loaded only when picked; a
// link through it with the provider's settings (project, chains 1 and 10,
// Arrow's name, page and icon) and the session closed afterwards; declined
// (the connection, the signature); the QR window closed; the relay
// unreachable (the provider's error, and no QR code within the watchdog); a
// smart-contract wallet (EIP-6492, a Safe's owner key); the dialog closed
// mid-signature; Link another wallet; a phone. Live: the sign-in box offering
// each way, signing in through WalletConnect, straight to WalletConnect when
// it's the only way, and a link through it on the live path (the code, then
// GoTrue's web3 grant on a throwaway client, then sa_wallet_link_finish).
// Chrome resolves no host but localhost, so nothing reaches a real relay.
// Shots to /tmp/wallet-shots. node e2e/wallet-connect.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
const { recoverMessageAddress } = require('viem');

const PORT = 4326, LIVE_PORT = 4328;
const DEMO = `http://localhost:${PORT}`, LIVE = `http://localhost:${LIVE_PORT}`;
const SHOTS = '/tmp/wallet-shots';
const PROJECT = 'e2e-walletconnect-project';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

function build(outDir, env) {
  const base = { ...process.env };
  for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_WALLET_SIGN_IN']) delete base[k];
  const r = spawnSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    stdio: 'inherit', env: { ...base, VITE_WALLETCONNECT_PROJECT_ID: PROJECT, VITE_E2E_WALLETCONNECT: '1', ...env },
  });
  if (r.status !== 0) throw new Error(`build to ${outDir} failed`);
}
const serve = (outDir, port) => spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(port), '--strictPort'], { stdio: 'ignore' });

const browserKey = privateKeyToAccount(generatePrivateKey());
const ownerKey = privateKeyToAccount(generatePrivateKey());
const phoneKeys = [privateKeyToAccount(generatePrivateKey()), privateKeyToAccount(generatePrivateKey()), privateKeyToAccount(generatePrivateKey())];
let phone = phoneKeys[0];

/** The WalletConnect stand-in's wallet (the phone), and optionally a browser wallet beside it. */
async function setup(ctx, { browserWallet = true } = {}) {
  await ctx.exposeFunction('__wcSign', async (hex) => phone.signMessage({ message: { raw: hex } }));
  await ctx.exposeFunction('__wcOwnerSign', async (hex) => ownerKey.signMessage({ message: { raw: hex } }));
  await ctx.addInitScript((address) => {
    window.__wcTest = {
      address, connect: 'approve', sign: 'approve', signHex: (h) => window.__wcSign(h), ownerSignHex: (h) => window.__wcOwnerSign(h),
      inits: [], connects: 0, connectedAt: 0, disconnects: 0, requests: [], live: false,
    };
  }, phone.address);
  if (browserWallet) {
    await ctx.exposeFunction('__testSign', async (hex) => browserKey.signMessage({ message: { raw: hex } }));
    await ctx.addInitScript((address) => {
      const provider = { async request({ method, params }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
        if (method === 'personal_sign') return window.__testSign(params[0]);
        throw new Error(`unsupported ${method}`);
      } };
      window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
        detail: Object.freeze({ info: { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'test.wallet' }, provider }),
      })));
    }, browserKey.address);
  }
  await ctx.route('https://score.snapshot.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: 1000, vp_by_strategy: [1000, 0, 0], vp_state: 'pending' } }) }));
}
const wcState = (p) => p.evaluate(() => { const t = window.__wcTest; return { connects: t.connects, connectedAt: t.connectedAt, disconnects: t.disconnects, live: t.live, requests: [...t.requests], inits: t.inits }; });
const settle = (p, n) => p.waitForFunction((k) => window.__wcTest.disconnects >= k && !window.__wcTest.live, n, { timeout: 5000 }).catch(() => {});

async function demo(b, errors) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await setup(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  const chunks = [];
  p.on('request', (r) => chunks.push(r.url()));
  const card = p.locator('[data-wallets]');
  const dlg = p.locator('[data-link-dialog]');
  const wcBtn = dlg.locator('[data-walletconnect]');
  const reopen = async () => {
    if (await dlg.count()) await dlg.locator('.close').click();
    await card.locator('[data-link-wallet]').click();
    await wcBtn.waitFor();
  };
  const failWith = async (scenario, words) => {
    await reopen();
    await p.evaluate((s) => Object.assign(window.__wcTest, s), scenario);
    await wcBtn.click();
    await p.waitForFunction((w) => (document.querySelector('[data-link-error]')?.textContent ?? '').includes(w), words, { timeout: 10000 }).catch(() => {});
    return dlg.locator('[data-link-error]').innerText().catch(() => '');
  };

  await p.goto(`${DEMO}/#/you`);
  await card.waitFor({ timeout: 15000 });
  await card.locator('[data-link-wallet]').click();
  await wcBtn.waitFor({ timeout: 5000 });
  await dlg.locator('[data-wallet-option="Test Wallet"]').waitFor({ timeout: 5000 });
  check((await wcBtn.innerText()).includes('Sign with WalletConnect') && (await dlg.innerText()).includes('a wallet on your phone or another device'), 'with a project ID, WalletConnect is offered beside the browser wallet');
  check(!chunks.some((u) => /walletconnect/i.test(u)), 'nothing of WalletConnect loads until it is picked');
  await p.screenshot({ path: `${SHOTS}/walletconnect-dialog-1440.png` });

  // A link through WalletConnect: one signature on the phone.
  await wcBtn.click();
  await dlg.locator('[data-linked], [data-link-error]').first().waitFor({ timeout: 10000 });
  const done = await dlg.innerText();
  check(done.includes(`Linked ${phone.address.slice(0, 6).toLowerCase()}`), `it links the phone's wallet through WalletConnect${done.includes('Linked') ? '' : `: ${done}`}`);
  check(chunks.some((u) => /walletconnect-e2e-[\w-]+\.js$/.test(u)), 'the provider was loaded when WalletConnect was picked');
  let s = await wcState(p);
  const o = s.inits[0] ?? {};
  check(s.inits.length === 1 && o.projectId === PROJECT && JSON.stringify(o.optionalChains) === '[1,10]' && !o.chains && o.showQrModal === true, `the provider gets the project ID, optional chains 1 and 10 and the QR modal (${JSON.stringify({ projectId: o.projectId, chains: o.optionalChains, qr: o.showQrModal })})`);
  check(o.metadata?.name === 'Arrow' && o.metadata?.url === DEMO && o.metadata?.icons?.[0] === `${DEMO}/arrow-icon.png`, `and Arrow's name, this page's origin and Arrow's icon (${JSON.stringify(o.metadata)})`);
  const icon = await p.evaluate(async (u) => { const r = await fetch(u); return `${r.status} ${r.headers.get('content-type')}`; }, o.metadata?.icons?.[0] ?? '');
  check(icon.startsWith('200 image/png'), `the icon is in the app's public files (${icon})`);
  check(s.requests.join(',') === 'eth_requestAccounts,personal_sign', `it asks for the account, then one personal_sign (${s.requests.join(', ')})`);
  await settle(p, 1);
  s = await wcState(p);
  check(s.disconnects === 1 && !s.live, 'the WalletConnect session is closed once the link is made');
  await dlg.getByRole('button', { name: 'Done' }).click();
  const phoneAddr = phone.address.toLowerCase();
  const row = card.locator(`[data-wallet="${phoneAddr}"]`);
  await row.locator('.wrow').click();
  await row.locator('summary').click();
  const msg = await row.locator('[data-signed-message]').innerText();
  check(msg.includes(`localhost:${PORT} wants you to sign in with your Ethereum account`) && msg.includes(phone.address) && /Link this wallet's ARROW to the Arrow account of the demo visitor\. Code arrow-link-[0-9a-f]{24}/.test(msg), 'the same Sign in with Ethereum message as from a browser wallet, naming the account and carrying the code');
  await row.locator('[data-check-signature]').click();
  await row.locator('[data-signature-ok]').waitFor({ timeout: 5000 }).catch(() => {});
  check((await row.locator('[data-signature-ok]').count()) === 1, "the phone's signature checks out");
  check((await card.locator('[data-link-wallet]').innerText()) === 'Link another wallet', 'the card now offers Link another wallet');

  // Declined, closed, unreachable: each said in words, and no session left.
  let err = await failWith({ connect: 'reject' }, 'declined');
  s = await wcState(p);
  check(err === 'The wallet declined. Nothing was linked.' && !s.live && s.disconnects === 1, `the wallet declines the connection: said so, no session (${err})`);
  err = await failWith({ connect: 'approve', sign: 'reject' }, 'declined');
  await settle(p, 2);
  s = await wcState(p);
  check(err === 'The wallet declined. Nothing was linked.' && s.disconnects === 2 && !s.live, `it declines the signature: said so, and the session is closed (${err}; ${s.disconnects} closed)`);
  await reopen();
  await p.evaluate(() => { window.__wcTest.connect = 'wait'; });
  await wcBtn.click();
  await p.locator('[data-wc-test-modal]').waitFor({ timeout: 5000 });
  check((await wcBtn.innerText()).includes('Waiting for the wallet'), 'while the QR window is open the button says it is waiting');
  await p.locator('[data-wc-test-close]').click();
  await p.waitForFunction(() => /window closed/.test(document.querySelector('[data-link-error]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
  err = await dlg.locator('[data-link-error]').innerText().catch(() => '');
  check(err === 'The WalletConnect window closed before a wallet connected. Nothing was linked.' && !(await wcState(p)).live, `closing the QR window says so (${err})`);
  err = await failWith({ connect: 'relay-down' }, "Couldn't reach");
  check(err === "Couldn't reach WalletConnect. Check the connection and try again.", `the provider can't reach its relay: said in words (${err})`);
  const t0 = Date.now();
  err = await failWith({ connect: 'relay-silent' }, "Couldn't reach");
  check(err === "Couldn't reach WalletConnect. Check the connection and try again." && !(await p.locator('[data-wc-test-modal]').count()), `no QR code within the watchdog (${((Date.now() - t0) / 1000).toFixed(1)} s in the e2e build): the QR window closes and it says the relay can't be reached`);

  // Smart-contract wallets: their signatures are checked on chain, which GoTrue doesn't do.
  err = await failWith({ connect: 'approve', sign: 'erc6492' }, 'smart-contract');
  await settle(p, 3);
  s = await wcState(p);
  check(err === "This is a smart-contract wallet (a Safe, Coinbase Smart Wallet or the like). Arrow can only check ordinary signatures for now, so this kind of wallet can't link or sign in yet." && s.disconnects === 3 && (await card.locator('[data-wallet]').count()) === 1, `an EIP-6492 signature: this kind of wallet can't link yet; nothing linked, session closed (${err})`);
  err = await failWith({ sign: 'owner-key' }, "isn't from");
  check(err.startsWith(`The signature isn't from ${phone.address.slice(0, 6).toLowerCase()}`) && err.includes("If it's a smart-contract wallet (a Safe, Coinbase Smart Wallet or the like), it can't link yet"), `a Safe's owner key signing for it: the signature isn't the wallet's, and smart-contract wallets can't link yet (${err})`);
  await settle(p, 4);

  // The dialog closed while the phone still has the signature request: the session goes.
  await reopen();
  await p.evaluate(() => { Object.assign(window.__wcTest, { sign: 'wait', requests: [] }); });
  await wcBtn.click();
  await p.waitForFunction(() => window.__wcTest.live && window.__wcTest.requests.includes('personal_sign'), null, { timeout: 5000 }).catch(() => {});
  check((await wcState(p)).live, 'the phone has the signature request');
  await dlg.locator('.close').click();
  await settle(p, 5);
  s = await wcState(p);
  check(s.disconnects === 5 && !s.live, 'closing the dialog mid-signature closes the WalletConnect session');
  await card.locator('[data-link-wallet]').click();
  await wcBtn.waitFor();
  await p.waitForTimeout(300);
  check(!(await dlg.locator('[data-link-error]').count()) && (await wcBtn.isEnabled()) && (await wcBtn.innerText()).includes('Sign with WalletConnect'), 'reopened, the dialog starts clean');

  // Another wallet through WalletConnect, after all that: the same provider, a new session.
  phone = phoneKeys[1];
  await p.evaluate((a) => Object.assign(window.__wcTest, { address: a, connect: 'approve', sign: 'approve' }), phone.address);
  await wcBtn.click();
  await dlg.locator('[data-linked]').waitFor({ timeout: 10000 }).catch(() => {});
  await settle(p, 6);
  s = await wcState(p);
  check((await dlg.locator('[data-linked]').count()) === 1 && s.inits.length === 1 && s.disconnects === 6 && !s.live, `a second wallet links on the same provider (made ${s.inits.length} time), its session closed too`);
  await dlg.getByRole('button', { name: 'Done' }).click();
  check((await card.locator('[data-wallet]').count()) === 2, 'two wallets on the card');
  await ctx.close();

  // A phone.
  phone = phoneKeys[0];
  const small = await b.newContext({ viewport: { width: 390, height: 844 } });
  await setup(small);
  const q = await small.newPage();
  q.on('pageerror', (e) => errors.push(String(e)));
  await q.goto(`${DEMO}/#/you`);
  await q.locator('[data-link-wallet]').click();
  await q.locator('[data-link-dialog] [data-walletconnect]').waitFor();
  await q.locator('[data-link-dialog] [data-wallet-option="Test Wallet"]').waitFor();
  await q.screenshot({ path: `${SHOTS}/walletconnect-dialog-390.png` });
  const box = await q.locator('[data-link-dialog]').boundingBox();
  const over = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(box && box.x >= 0 && box.x + box.width <= 390 && over <= 1, `the dialog fits a 390 px phone (${Math.round(box?.width ?? 0)} px wide, ${over} px sideways scroll)`);
  await small.close();
}

// The live path, against a Supabase mocked in the browser.
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'maya@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-11-11T00:00:00Z' };
const WALLET_USER = { id: '22222222-2222-2222-2222-222222222222', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'web3' }, user_metadata: {}, created_at: '2026-12-06T00:00:00Z' };
const TOKENS = Object.fromEntries([USER, WALLET_USER].map((u) => [u.id, `h.${Buffer.from(JSON.stringify({ sub: u.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).toString('base64url')}.s`]));
const token = (u) => TOKENS[u.id];
const sessionFor = (u) => ({ access_token: token(u), refresh_token: `r-${u.id}`, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: u });
async function mockSupabase(ctx, calls) {
  let links = [];
  await ctx.route('https://mock.supabase.test/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    const auth = req.headers().authorization ?? '';
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'web3') {
      calls.push({ fn: 'web3', body, at: Date.now() });
      return route.fulfill({ json: sessionFor(body.message?.includes('Sign in to Arrow') ? USER : WALLET_USER) });
    }
    if (u.pathname === '/auth/v1/user') return route.fulfill({ json: USER });
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      const fn = u.pathname.slice('/rest/v1/rpc/'.length);
      calls.push({ fn, args: body, auth, at: Date.now() });
      if (fn === 'sa_join') return route.fulfill({ json: { user_id: USER.id, display_name: 'maya', avatar_url: null, github: null, role: 'member' } });
      if (fn === 'sa_registry_claim') return route.fulfill({ json: { person_id: null, linked: false, how: null } });
      if (fn === 'sa_wallet_link_start') return route.fulfill({ json: `arrow-link-${'0123456789ab'.repeat(2)}` });
      if (fn === 'sa_wallet_link_finish') {
        const address = (await recoverMessageAddress({ message: body.p_message, signature: body.p_signature })).toLowerCase();
        links = [...links, { address, user_id: USER.id, linked_at: new Date().toISOString(), message: body.p_message, signature: null }];
        return route.fulfill({ json: { address } });
      }
      return route.fulfill({ json: null });
    }
    if (u.pathname === '/rest/v1/sa_wallet_links_public') return route.fulfill({ json: links });
    if (u.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
}

async function live(b, errors) {
  phone = phoneKeys[2];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await setup(ctx);
  const calls = [];
  await mockSupabase(ctx, calls);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  const box = p.locator('.dlg[aria-labelledby="signin-title"]');

  // The sign-in box: a browser wallet and WalletConnect, so it asks which.
  await p.goto(`${LIVE}/#/quiver/overview/v1-1`);
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  await p.locator('[data-wallet-sign-in]').click();
  await p.locator('[data-wallet-choices]').waitFor({ timeout: 5000 });
  const ways = await p.locator('[data-wallet-choices] .wbtn').allInnerTexts();
  check(ways.map((w) => w.trim()).join(' | ') === 'Sign in with Test Wallet | Sign in with WalletConnect', `with two ways to a wallet, the sign-in box shows both (${ways.join(' | ')})`);
  await p.screenshot({ path: `${SHOTS}/walletconnect-sign-in-1440.png` });
  await p.locator('[data-wallet-choices] [data-walletconnect]').click();
  await box.waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  const w3 = calls.find((c) => c.fn === 'web3' && c.body.message?.includes('Sign in to Arrow'));
  const who = w3 ? (await recoverMessageAddress({ message: w3.body.message, signature: w3.body.signature })).toLowerCase() : null;
  check(!!w3 && w3.body.chain === 'ethereum' && who === phone.address.toLowerCase() && w3.body.message.includes(`localhost:${LIVE_PORT} wants you to sign in with your Ethereum account`), 'signing in through WalletConnect hands GoTrue a Sign in with Ethereum message the phone signed');
  await p.waitForFunction(() => !document.querySelector('.scrim'), null, { timeout: 5000 }).catch(() => {});
  check((await p.getByRole('button', { name: 'Sign in', exact: true }).count()) === 0 && calls.some((c) => c.fn === 'sa_join'), 'and it is signed in');
  await settle(p, 1);
  check((await wcState(p)).disconnects === 1, 'the WalletConnect session is closed after signing in');

  // Linking through WalletConnect, live: the code once connected, GoTrue on a throwaway client, then the link as the wallet.
  await p.goto(`${LIVE}/#/you`);
  const card = p.locator('[data-wallets]');
  await card.waitFor({ timeout: 15000 });
  await card.locator('[data-link-wallet]').click();
  await p.locator('[data-link-dialog] [data-walletconnect]').click();
  await p.locator('[data-linked], [data-link-error]').first().waitFor({ timeout: 10000 });
  const err = await p.locator('[data-link-error]').innerText().catch(() => '');
  const start = calls.find((c) => c.fn === 'sa_wallet_link_start');
  const grant = calls.find((c) => c.fn === 'web3' && c.body.message?.includes("Link this wallet's ARROW"));
  const fin = calls.find((c) => c.fn === 'sa_wallet_link_finish');
  const s = await wcState(p);
  check(!err && (await p.locator('[data-linked]').count()) === 1, `live: linked through WalletConnect${err ? `: ${err}` : ''}`);
  check(!!start && start.at >= s.connectedAt && start.auth === `Bearer ${token(USER)}`, "the account asks for the code once the phone's wallet is connected");
  check(!!grant && grant.body.message.includes('Code arrow-link-') && (await recoverMessageAddress({ message: grant.body.message, signature: grant.body.signature })).toLowerCase() === phone.address.toLowerCase(), "GoTrue's web3 grant gets the link message the phone signed");
  check(!!fin && fin.auth === `Bearer ${token(WALLET_USER)}` && fin.args.p_code === `arrow-link-${'0123456789ab'.repeat(2)}` && fin.args.p_message === grant?.body.message && fin.args.p_signature === grant?.body.signature, 'sa_wallet_link_finish runs as the wallet (the throwaway client), with the code, message and signature');
  await p.getByRole('button', { name: 'Done' }).click();
  await card.locator(`[data-wallet="${phone.address.toLowerCase()}"]`).waitFor({ timeout: 5000 }).catch(() => {});
  check((await card.locator(`[data-wallet="${phone.address.toLowerCase()}"]`).count()) === 1 && (await p.getByRole('button', { name: 'Sign in', exact: true }).count()) === 0, 'the card reads the link back, and the account is still the one signed in');
  await settle(p, 2);
  check((await wcState(p)).disconnects === 2 && !(await wcState(p)).live, 'and that WalletConnect session is closed too');
  await ctx.close();

  // No wallet in this browser: WalletConnect is the only way, so the button goes straight to it.
  const solo = await b.newContext({ viewport: { width: 390, height: 844 } });
  await setup(solo, { browserWallet: false });
  await mockSupabase(solo, []);
  const q = await solo.newPage();
  q.on('pageerror', (e) => errors.push(String(e)));
  await q.goto(`${LIVE}/#/quiver/overview/v1-1`);
  await q.getByRole('button', { name: 'Sign in', exact: true }).click();
  await q.evaluate(() => { window.__wcTest.connect = 'wait'; });
  await q.locator('[data-wallet-sign-in]').click();
  await q.locator('[data-wc-test-modal]').waitFor({ timeout: 5000 }).catch(() => {});
  check((await q.locator('[data-wc-test-modal]').count()) === 1 && !(await q.locator('[data-wallet-choices]').count()), 'with WalletConnect the only way, Sign in with a linked wallet opens it directly');
  await q.locator('[data-wc-test-close]').click();
  await q.waitForFunction(() => /window closed/.test(document.querySelector('.dlg .err')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
  const said = await q.locator('.dlg .err').innerText().catch(() => '');
  check(said === 'The WalletConnect window closed before a wallet connected.', `closing it says so, without talk of linking (${said})`);
  await q.screenshot({ path: `${SHOTS}/walletconnect-sign-in-390.png` });
  await solo.close();
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  build('/tmp/wallet-connect-demo', {});
  build('/tmp/wallet-connect-live', { VITE_SUPABASE_URL: 'https://mock.supabase.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock', VITE_WALLET_SIGN_IN: '1' });
  const srv = [serve('/tmp/wallet-connect-demo', PORT), serve('/tmp/wallet-connect-live', LIVE_PORT)];
  await new Promise((r) => setTimeout(r, 2500));
  const b = await chromium.launch({ executablePath: exe, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  try {
    await demo(b, errors);
    await live(b, errors);
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    await b.close();
    srv.forEach((s) => s.kill());
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
