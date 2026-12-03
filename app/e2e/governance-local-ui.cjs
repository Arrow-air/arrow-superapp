// Arrow DAO in the browser against a real Supabase (a local stack, as for
// e2e/governance-local.cjs): a holder makes a proposal from the page (the
// database reads the chains then), votes on it, sees another holder's vote,
// the count against the quorum, the two blocks and every wallet's ARROW, and
// the result when it closes. Holders' real addresses are linked straight into
// the local database; Snapshot's scorer (what Your ARROW shows before a
// proposal) is mocked; the chains are real.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... DB=postgresql://... SITE=http://localhost:4318 node e2e/governance-local-ui.cjs
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SUPA, ANON, DB } = process.env;
const SITE = process.env.SITE ?? 'http://localhost:4318';
if (!SUPA || !ANON || !DB) { console.error('Set SUPA, ANON and DB'); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPA)) { console.error('Local stacks only'); process.exit(2); }
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
const sql = (q) => execFileSync('psql', [DB, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const VESTED = '0x06a61f56de8c6a2735d1dea68340d201dded7348';
const BIG = '0x0997bcfef1aeef9772d1255f5983996c64c55fcc';

(async () => {
  sql(`delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}')`);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-gov-'));
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: SUPA, VITE_SUPABASE_PUBLISHABLE_KEY: ANON } });
  const srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://0.0.0.0:${new URL(SITE).port}`, '--no-clipboard'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const b = await chromium.launch({ executablePath: exe });
  const errors = [];
  const emails = [];
  try {
    // B, by the API: a holder who'll vote Against.
    const bc = createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const bEmail = `govui-b-${Date.now()}@example.test`; emails.push(bEmail);
    const { data: bs } = await bc.auth.signUp({ email: bEmail, password: 'gov-ui-password-1' });
    await bc.rpc('sa_join');
    sql(`insert into public.sa_wallet_links (address, user_id, message, signature) values ('${BIG}', '${bs.user.id}', 'test link (local)', '0x${'1'.repeat(130)}')`);

    const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
    await ctx.route('https://score.snapshot.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { vp: 19904, vp_by_strategy: [0, 0, 19904], vp_state: 'pending' } }) }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());

    // A signs up in the page; A's wallet holds 19,904 vested ARROW.
    const email = `govui-a-${Date.now()}@example.test`; emails.push(email);
    await p.goto(`${SITE}/#/dao/proposals`);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.getByRole('button', { name: 'Use email and password instead' }).click();
    await p.getByRole('button', { name: 'Create an account' }).click();
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill('gov-ui-password-1');
    await p.getByRole('button', { name: 'Create account' }).click();
    await p.waitForFunction(() => /govui-a/.test(document.querySelector('.account')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    if (await p.locator('.scrim .close').count()) await p.locator('.scrim .close').first().click();
    const uid = sql(`select id from auth.users where email = '${email}'`);
    sql(`insert into public.sa_wallet_links (address, user_id, message, signature) values ('${VESTED}', '${uid}', 'test link (local)', '0x${'1'.repeat(130)}')`);
    check((await p.locator('[data-proposals]').innerText()).includes('15,000 ARROW to propose'), 'Proposals loads from the database');

    // A proposes from the page.
    await p.goto(`${SITE}/#/dao/proposals/new`);
    await p.reload();
    await p.locator('[data-new-proposal-page]').waitFor();
    await p.waitForFunction(() => /19,904 ARROW\./.test(document.querySelector('[data-propose-weight]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    check((await p.locator('[data-propose-weight]').innerText()).includes('19,904 ARROW.'), 'New proposal: 19,904 ARROW in the linked wallet, enough');
    await p.getByPlaceholder('What it decides, in one line').fill('Ratify: Arrow votes on app.arrowair.com');
    await p.getByPlaceholder('What changes, why, what it costs, and what happens if it passes').fill('Local test proposal.');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-\d+/, { timeout: 30000 }).catch(() => {});
    const err = await p.locator('[data-propose-error]').innerText().catch(() => '');
    const pid = (p.url().match(/P-\d+/) ?? [''])[0];
    check(!!pid && !err, `published as ${pid || '?'}: the database read the chains${err ? `: ${err}` : ''}`);
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-outcome-label]').innerText()) === 'Opening soon', 'voting opens a day later');
    const row = JSON.parse(sql(`select row_to_json(x) from public.sa_proposals x where id = '${pid}'`));
    const page = await p.locator('[data-proposal-page]').innerText();
    check(page.includes(String(row.l1_block)) && page.includes(String(row.op_block)), `the page shows the two blocks the database read (${row.l1_block}, ${row.op_block})`);

    // Open it (locally), vote in the page, and B votes by the API.
    sql(`update public.sa_proposals set starts_at = now() - interval '1 minute' where id = '${pid}'`);
    await p.reload();
    await p.locator('[data-my-weight]').waitFor({ timeout: 10000 });
    check((await p.locator('[data-my-weight]').innerText()).includes(`19,904 ARROW when ${pid} was made`), "your weight is what your wallet held at the proposal's blocks");
    await p.locator('label.opt', { hasText: 'For' }).click();
    await p.locator('[data-cast]').click();
    await p.locator('[data-voted], [data-vote-error]').first().waitFor({ timeout: 10000 });
    check((await p.locator('[data-voted]').count()) === 1, `the vote goes in${await p.locator('[data-vote-error]').innerText().catch(() => '')}`);
    const bv = await bc.rpc('sa_proposal_vote', { p_id: pid, p_choice: 2 });
    check(!bv.error, 'B votes Against by the API');
    await p.reload();
    await p.locator('[data-ballots]').waitFor({ timeout: 10000 });
    const ballots = await p.locator('[data-ballots]').innerText();
    check(ballots.includes('You') && /1\.27M/.test(ballots), "the ballots show your vote and B's 1.27M");
    check((await p.locator('[data-choice="Against"]').innerText()).includes('1.27M') && (await p.locator('[data-quorum]').innerText()).includes('of 2M quorum'), 'the count against the quorum');
    await p.locator('.wtab summary').click();
    check((await p.locator('.wtab').innerText()).includes('19,904'), "every wallet's ARROW at those blocks is listed");

    // Closed under the quorum.
    sql(`update public.sa_proposals set ends_at = now() - interval '1 second' where id = '${pid}'`);
    await p.reload();
    await p.locator('[data-outcome-label]').waitFor();
    check((await p.locator('[data-outcome-label]').innerText()) === 'No quorum', 'closed under 2M: No quorum, the same as the database says');
    const t = (await bc.rpc('sa_proposal_tally', { p_id: pid })).data;
    check(t?.outcome === 'no quorum', '(sa_proposal_tally agrees)');
    await p.goto(`${SITE}/#/dao/proposals`);
    await p.locator(`[data-proposal="${pid}"]`).waitFor({ timeout: 10000 });
    check((await p.locator(`[data-proposal="${pid}"]`).innerText()).includes('No quorum'), 'and the list says so');
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    sql(`delete from public.sa_proposals; update public.sa_counters set value = 0 where name = 'proposal'; delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}')`);
    for (const e of emails) sql(`delete from auth.users where email = '${e}'`);
    await b.close();
    srv.kill();
    fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
