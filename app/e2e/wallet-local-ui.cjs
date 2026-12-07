// The wallet link in the browser against a real Supabase (a local stack, as
// for e2e/wallet-local.cjs): an email account links a wallet from Your Arrow
// with one signature, GoTrue checks it, the card reads the link back from
// sa_wallet_links; the account signs out and signs back in with the wallet;
// unlinking stops that. The wallet is a mock EIP-6963 wallet whose
// signatures are real (viem, in Node); Snapshot's scorer is mocked.
// Builds its own copy of the app against the stack, served at SITE.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... DB=postgresql://... SITE=http://localhost:4318 node e2e/wallet-local-ui.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');

const { SUPA, ANON, DB } = process.env;
const SITE = process.env.SITE ?? 'http://localhost:4318';
if (!SUPA || !ANON || !DB) { console.error('Set SUPA, ANON and DB'); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPA)) { console.error('Local stacks only'); process.exit(2); }
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
const sql = (q) => execFileSync('psql', [DB, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const key = privateKeyToAccount(generatePrivateKey());
const addr = key.address.toLowerCase();

(async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-local-'));
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], {
    stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: SUPA, VITE_SUPABASE_PUBLISHABLE_KEY: ANON, VITE_WALLET_SIGN_IN: '1' },
  });
  const port = new URL(SITE).port;
  const srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://0.0.0.0:${port}`, '--no-clipboard'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const b = await chromium.launch({ executablePath: exe });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
    await ctx.exposeFunction('__testSign', async (hex) => key.signMessage({ message: Buffer.from(hex.slice(2), 'hex').toString('utf8') }));
    await ctx.addInitScript((address) => {
      const provider = { async request({ method, params }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
        if (method === 'personal_sign') return window.__testSign(params[0]);
        throw new Error(`unsupported ${method}`);
      } };
      window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
        detail: Object.freeze({ info: { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'test.wallet' }, provider }),
      })));
    }, key.address);
    await ctx.route('https://score.snapshot.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: 4321, vp_by_strategy: [4000, 321, 0], vp_state: 'pending' } }) }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());

    // An email account.
    const email = `ui-${Date.now()}@example.test`;
    await p.goto(`${SITE}/#/quiver/overview/v1-1`);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    check(await p.locator('[data-wallet-sign-in]').isVisible(), 'the sign-in box offers a linked wallet');
    await p.getByRole('button', { name: 'Use email and password instead' }).click();
    await p.getByRole('button', { name: 'Create an account' }).click();
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill('ui-test-password-1');
    await p.getByRole('button', { name: 'Create account' }).click();
    // Local stacks don't confirm email, so the account is signed in at once; the box still says to check mail.
    await p.waitForFunction(() => /ui-/.test(document.querySelector('.account')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    if (await p.locator('.scrim .close').count()) await p.locator('.scrim .close').first().click();
    const uid = sql(`select id from auth.users where email = '${email}'`);
    check(!!uid && sql(`select count(*) from public.sa_members where user_id = '${uid}'`) === '1', 'signed up and joined');

    // Link the wallet from Your Arrow.
    await p.goto(`${SITE}/#/you`);
    const card = p.locator('[data-wallets]');
    await card.waitFor({ timeout: 15000 });
    check((await card.locator('[data-no-wallets]').count()) === 1, 'Your ARROW: no wallet yet');
    await card.locator('[data-link-wallet]').click();
    await p.locator('[data-wallet-option="Test Wallet"]').click();
    await p.locator('[data-linked], [data-link-error]').first().waitFor({ timeout: 20000 });
    const err = await p.locator('[data-link-error]').innerText().catch(() => '');
    check(!err && (await p.locator('[data-linked]').count()) === 1, `GoTrue checked the signature and the wallet is linked${err ? `: ${err}` : ''}`);
    await p.getByRole('button', { name: 'Done' }).click().catch(() => {});
    await p.locator(`[data-wallet="${addr}"]`).waitFor({ timeout: 10000 }).catch(() => {});
    check((await card.locator(`[data-wallet="${addr}"]`).count()) === 1 && (await card.innerText()).includes('4,321 ARROW'), 'the card reads the link back from sa_wallet_links, with its ARROW');
    check(sql(`select user_id from auth.identities where provider = 'web3' and lower(provider_id) = 'web3:ethereum:${addr}'`) === uid, "the wallet's identity is on the account");
    check(sql(`select count(*) from auth.users where email is null and created_at > now() - interval '10 minutes' and id not in (select user_id from auth.identities where provider <> 'web3')`) === '0', 'no throwaway wallet account left behind');
    await card.locator(`[data-wallet="${addr}"] .wrow`).click();
    await card.locator('[data-check-signature]').click();
    await card.locator('[data-signature-pending]').waitFor({ timeout: 5000 });
    check(true, 'a fresh link keeps its signature private for now (GoTrue would still take it as a sign-in)');
    // Past that window (the link backdated, locally), the stored signature checks out in the browser.
    sql(`update public.sa_wallet_links set linked_at = now() - interval '16 minutes' where address = '${addr}' and unlinked_at is null`);
    await p.reload();
    await card.locator(`[data-wallet="${addr}"]`).waitFor({ timeout: 10000 });
    await card.locator(`[data-wallet="${addr}"] .wrow`).click();
    await card.locator('[data-check-signature]').click();
    await card.locator('[data-signature-ok]').waitFor({ timeout: 5000 });
    check(true, "the stored signature checks out in the browser");
    check(!fs.existsSync('x') && (await p.evaluate(() => Object.keys(localStorage).filter((k) => /throwaway/.test(k)).length)) === 0, 'the throwaway sign-in left nothing in storage');

    // Sign out, sign back in with the wallet.
    await p.getByRole('button', { name: /ui-/ }).click();
    await p.getByRole('menuitem', { name: /Sign out/ }).click().catch(async () => { await p.getByText('Sign out').click(); });
    await p.waitForTimeout(800);
    await p.goto(`${SITE}/#/quiver/overview/v1-1`);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.locator('[data-wallet-sign-in]').click();
    await p.waitForFunction(() => /ui-/.test(document.querySelector('.account')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    check((await p.locator('.account').innerText()).includes('ui-'), 'the linked wallet signs in to the same account');

    // Unlink; the wallet stops opening it.
    await p.goto(`${SITE}/#/you`);
    await card.waitFor();
    await card.locator(`[data-wallet="${addr}"] .wrow`).click();
    await card.locator('[data-unlink]').click();
    await p.waitForTimeout(800);
    check(sql(`select count(*) from public.sa_wallet_links where address = '${addr}' and unlinked_at is null`) === '0' && (await card.locator('[data-no-wallets]').count()) === 1, 'Unlink closes the link');
    await p.getByRole('button', { name: /ui-/ }).click();
    await p.getByText('Sign out').click();
    await p.waitForTimeout(800);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.locator('[data-wallet-sign-in]').click();
    await p.waitForTimeout(1500);
    const refused = await p.locator('.dlg .err').innerText().catch(() => '');
    check(/No Arrow account has this wallet/.test(refused), `an unlinked wallet's sign-in is refused, with why (${refused})`);
    await p.screenshot({ path: '/tmp/wallet-shots/local-refused.png' });

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    sql(`delete from auth.users where email = '${email}'`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    await b.close();
    srv.kill();
    fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
