// Arrow DAO in the browser against a real Supabase (a local stack, as for
// e2e/governance-local.cjs): a holder makes a proposal from the page (the
// database reads the chains then), votes on it, sees another holder's vote,
// the count against the quorum, the two blocks and every wallet's ARROW, and
// the result when it closes. Holders' real addresses are linked straight into
// the local database; Snapshot's scorer (what Your ARROW shows before a
// proposal) is mocked; the chains are real. Then the one-account cap: two
// accounts count 0; with a third, and the weights set locally to 12M against
// two 1.5M accounts, the capped 12M loses and the page's count, quorum and
// result match sa_proposal_tally.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... DB=postgresql://... SITE=http://localhost:4318 node e2e/governance-local-ui.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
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
const SMALL = '0xe71a49c31028f91454dee6f0f621fa70026f3605';
// The page's number format (governance.ts arrow()).
const arrow = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })}M` : n >= 1e4 ? `${Math.round(n / 1e3).toLocaleString('en-US')}K` : Math.round(n).toLocaleString('en-US'));
// An account's weight on a proposal, set locally.
const setWeight = (pid, uid, n) => sql(`update public.sa_proposal_weights set l1 = ${n}, op = 0, vesting = 0 where proposal_id = '${pid}' and user_id = '${uid}'`);

(async () => {
  sql(`delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}','${SMALL}')`);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-gov-'));
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: SUPA, VITE_SUPABASE_PUBLISHABLE_KEY: ANON } });
  const srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://0.0.0.0:${new URL(SITE).port}`, '--no-clipboard'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const b = await chromium.launch({ executablePath: exe });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  const emails = [];
  try {
    // B, by the API: a holder who'll vote Against.
    const bc = createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const bEmail = `govui-b-${Date.now()}@example.test`; emails.push(bEmail);
    const { data: bs } = await bc.auth.signUp({ email: bEmail, password: 'gov-ui-password-1' });
    await bc.rpc('sa_join');
    sql(`insert into public.sa_wallet_links (address, user_id, message, signature) values ('${BIG}', '${bs.user.id}', 'test link (local)', '0x${'1'.repeat(130)}')`);
    // C, by the API: a small holder, the third account.
    const cc = createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const cEmail = `govui-c-${Date.now()}@example.test`; emails.push(cEmail);
    const { data: cs } = await cc.auth.signUp({ email: cEmail, password: 'gov-ui-password-1' });
    await cc.rpc('sa_join');
    sql(`insert into public.sa_wallet_links (address, user_id, message, signature) values ('${SMALL}', '${cs.user.id}', 'test link (local)', '0x${'1'.repeat(130)}')`);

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
    // Two accounts: a third can't hold, so both count 0.
    check((await p.locator('[data-counts-as]').allInnerTexts()).join('|') === 'counts as 0|counts as 0' && (await p.locator('[data-choice="Against"] .cval').innerText()) === '0 0%'
      && (await p.locator('[data-quorum]').innerText()).startsWith('0 of 2M quorum'), 'two accounts voting: both ballots count 0, and the count against the quorum shows it');
    check((await p.locator('[data-cap-now]').innerText()) === 'Fewer than three accounts with ARROW have voted, so nothing counts yet.' && (await p.locator('[data-my-cap]').innerText()) === 'Your vote counts as 0 under the cap.', 'the page says why');
    await p.locator('.wtab summary').click();
    check((await p.locator('.wtab').innerText()).includes('19,904'), "every wallet's ARROW at those blocks is listed");

    // Closed under the quorum.
    sql(`update public.sa_proposals set ends_at = now() - interval '1 second' where id = '${pid}'`);
    await p.reload();
    await p.locator('[data-outcome-label]').waitFor();
    check((await p.locator('[data-outcome-label]').innerText()) === 'No quorum', 'closed under 2M: No quorum, the same as the database says');
    let t = (await bc.rpc('sa_proposal_tally', { p_id: pid })).data;
    check(t?.outcome === 'no quorum' && Number(t.cap_at) === 0 && Number(t.total) === 0, '(sa_proposal_tally agrees: cap at 0, nothing counted)');
    await p.goto(`${SITE}/#/dao/proposals`);
    await p.locator(`[data-proposal="${pid}"]`).waitFor({ timeout: 10000 });
    check((await p.locator(`[data-proposal="${pid}"]`).innerText()).includes('No quorum'), 'and the list says so');

    // The cap decides it: reopened (locally), C votes For, and the weights are
    // set to round numbers: B's 12M Against, A's and C's 1.5M For.
    sql(`update public.sa_proposals set ends_at = now() + interval '1 day' where id = '${pid}'`);
    const cv = await cc.rpc('sa_proposal_vote', { p_id: pid, p_choice: 1 });
    setWeight(pid, uid, 1500000); setWeight(pid, bs.user.id, 12000000); setWeight(pid, cs.user.id, 1500000);
    await p.goto(`${SITE}/#/dao/proposals/${pid}`);
    await p.reload();
    await p.locator('[data-ballots]').waitFor({ timeout: 10000 });
    const bRow = p.locator('[data-ballots] tbody tr').first();
    check(!cv.error && (await bRow.innerText()).includes('Against') && (await bRow.locator('td.num').innerText()).replace(/\s+/g, ' ') === '12M counts as 1.5M' && (await p.locator('[data-counts-as]').count()) === 1,
      "C votes For; B's 12M ballot shows its ARROW and counts as 1.5M, a third");
    check((await p.locator('[data-choice="For"] .cval').innerText()).startsWith('3M') && (await p.locator('[data-choice="Against"] .cval').innerText()).startsWith('1.5M')
      && (await p.locator('[data-quorum]').innerText()).startsWith('4.5M of 2M quorum: reached'), 'the count and the quorum line use the capped weight: For 3M, Against 1.5M, 4.5M of 2M');
    check((await p.locator('[data-cap-now]').innerText()) === 'One account over a third counts as 1.5M: 4.5M of the 15M ARROW voted counts.' && (await p.locator('[data-my-cap]').count()) === 0, 'one account over a third; yours counts in full');
    t = (await bc.rpc('sa_proposal_tally', { p_id: pid })).data;
    const shown = await Promise.all(['For', 'Against', 'Abstain'].map((c) => p.locator(`[data-choice="${c}"] .cval`).innerText()));
    check(t.scores.every((s, i) => shown[i].startsWith(`${arrow(Number(s))} `)) && (await p.locator('[data-quorum]').innerText()).startsWith(`${arrow(Number(t.total))} of`) && Number(t.cap_at) === 1500000,
      `the page's count is sa_proposal_tally's (${t.scores.map((s) => arrow(Number(s))).join(', ')}; cap at ${arrow(Number(t.cap_at))})`);
    sql(`update public.sa_proposals set ends_at = now() - interval '1 second' where id = '${pid}'`);
    await p.reload();
    await p.locator('[data-outcome-label]').waitFor();
    t = (await bc.rpc('sa_proposal_tally', { p_id: pid })).data;
    check((await p.locator('[data-outcome-label]').innerText()) === 'Passed' && t.outcome === 'passed' && Number(t.uncapped_total) === 15000000,
      'closed: Passed, as sa_proposal_tally says (uncapped, 12M Against would have won)');
    await p.goto(`${SITE}/#/dao/proposals`);
    await p.locator(`[data-proposal="${pid}"]`).waitFor({ timeout: 10000 });
    check((await p.locator(`[data-proposal="${pid}"]`).innerText()).includes('Passed · For 3M · 4.5M counted'), 'and the list says so');
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `threw: ${e.message}`);
  } finally {
    sql(`delete from public.sa_proposals; update public.sa_counters set value = 0 where name = 'proposal'; delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}','${SMALL}')`);
    for (const e of emails) sql(`delete from auth.users where email = '${e}'`);
    await b.close();
    srv.kill();
    fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
