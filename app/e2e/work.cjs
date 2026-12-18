// The Work board and claims in the demo build (Gavin, Dec 15: "Yes, add
// tests"). First AIP-004's payout (src/modules/growth/work.ts) on its own:
// rates, the ARROW share counted x1.5, no ARROW without a price. Then the
// pages: who sees the board, the ledger (tabs, counts, worth, the project
// menu), logging work and the form "Log it" prefills, an entry in the
// slide-out pane, the Senate review (pay with expenses, back it, talk it
// over, not for now), the pane closing on a click outside, what survives a
// reload, claims on the Overview and the review queue, logging from a claim
// (it keeps its source, the claim links to it, a second log is refused), the
// bell's decision and lapsing-claim notices, and a phone.
// Prices are mocked: ARROW $0.10 (e2e/price-mocks.cjs). Shots to /tmp/work-shots.
// node e2e/work.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const PORT = 4333;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/work-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const squash = (s) => s.replace(/\s+/g, ' ').trim();

// payout() and the constants as the app builds them. work.ts imports the app's
// state (Vue, the backend), so only its pure part is bundled: the functions are
// copied out of the source by name and checked against hand-worked sums.
function loadPayout() {
  const src = fs.readFileSync(path.join(__dirname, '../src/modules/growth/work.ts'), 'utf8');
  const pick = (re) => { const m = src.match(re); if (!m) throw new Error(`work.ts: ${re} not found`); return m[0]; };
  const code = [
    "type Level = 1 | 2 | 3 | 4 | 5;",
    pick(/export const LEVELS[^\n]*\n/),
    pick(/export const RATE[^\n]*\n/),
    pick(/export const ARROW_BONUS[^\n]*\n/),
    pick(/export const MIN_ARROW[^\n]*\n/),
    pick(/export const ARROW_STEPS[^\n]*\n/),
    pick(/export function payout\([\s\S]*?\n}\n/),
  ].join('\n');
  const out = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' });
  const m = { exports: {} };
  new Function('module', 'exports', out.code)(m, m.exports);
  return m.exports;
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

function payoutChecks() {
  const { payout, RATE, ARROW_STEPS, MIN_ARROW, ARROW_BONUS } = loadPayout();
  check(JSON.stringify(RATE) === JSON.stringify({ 1: 19, 2: 34, 3: 48, 4: 64, 5: 75 }) && ARROW_BONUS === 1.5 && MIN_ARROW === 10,
    "work.ts: AIP-004's rates ($19, $34, $48, $64, $75 an hour), ARROW x1.5, at least 10% in ARROW");
  check(ARROW_STEPS.length === 19 && ARROW_STEPS[0] === 10 && ARROW_STEPS[18] === 100 && ARROW_STEPS.every((p, i) => p === 10 + 5 * i),
    'the ARROW share: 10% to 100% in 5% steps');
  const a = payout(6, 4, 50, 0.1);
  check(near(a.usd, 384) && near(a.usdc, 192) && near(a.arrow, 2880), 'level 4, 6 h, half in ARROW at $0.10: $384, $192 USDC and 2,880 ARROW ($192 of ARROW x1.5)');
  const b = payout(4, 2, 25, 0.1);
  check(near(b.usd, 136) && near(b.usdc, 102) && near(b.arrow, 510), 'level 2, 4 h, 25% at $0.10: $136, $102 USDC and 510 ARROW');
  const c = payout(3, 1, 100, 0.2);
  check(near(c.usdc, 0) && near(c.arrow, 427.5), 'all in ARROW: no USDC, $57 of ARROW at $0.20 x1.5 = 427.5');
  const d = payout(5, 3, 40, 0);
  check(near(d.usd, 240) && near(d.usdc, 144) && d.arrow === 0, 'no price: the USDC part still, no ARROW');
  check(payout(0, 5, 10, 0.1).usd === 0, 'no hours, nothing');
}

(async () => {
  payoutChecks();
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fixedPrices(b);
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    const role = async (name) => {
      await p.locator('.demo .trigger').click();
      await p.locator('.demo .seg button', { hasText: name }).click();
      await p.locator('.demo .trigger').click();
    };
    const senate = async (on) => {
      await p.locator('.demo .trigger').click();
      const box = p.locator('[data-demo-senate] input');
      if ((await box.isChecked()) !== on) await box.click();
      await p.locator('.demo .trigger').click();
    };
    const board = async (q = '') => {
      await p.goto(`${BASE}/?s=work${q}`);
      await p.locator('[data-growth-work], [data-work-locked]').first().waitFor({ timeout: 10000 });
    };
    const tabCount = async (id) => Number((await p.locator(`[data-work-tab="${id}"] .tn`).innerText()).trim());
    const rows = () => p.locator('[data-work-ledger] [data-work]').evaluateAll((els) => els.map((e) => e.dataset.work));

    // Who sees it: every signed-in member (Gavin, Dec 17); signed out, a lock.
    await board();
    await role('Signed out');
    await board();
    check(await p.locator('[data-work-locked]').isVisible() && (await p.locator('[data-log-work]').count()) === 0 && (await p.locator('[data-work-ledger]').count()) === 0,
      'signed out, the board is locked, with no ledger and no Log work');
    await role('Member');
    await board();
    check((await p.locator('[data-work-ledger]').count()) === 1 && (await p.locator('[data-log-work]').count()) === 1, 'a member sees the ledger and Log work');
    check((await p.locator('[data-trial]').count()) === 0, 'with no trusted-circle-only banner');
    await p.locator('[data-log-work]').click();
    await p.locator('[data-work-close]').click();
    check((await p.locator('[data-work-form]').count()) === 0 && (await p.locator('[data-log-work]').count()) === 1, 'the form closes from its X, and Log work comes back');
    await role('Lead');
    await board();
    check((await p.locator('[data-work-ledger]').count()) === 1 && (await p.locator('[data-log-work]').count()) === 1, 'a lead sees the ledger and Log work');

    // The ledger: tabs and counts, and what each entry is worth.
    check(await tabCount('waiting') === 8 && await tabCount('talk') === 2 && await tabCount('paid') === 2 && await tabCount('declined') === 1 && await tabCount('mine') === 1,
      'the tabs count the samples: 8 for the next review, 2 to talk over, 2 paid, 1 declined, 1 of yours');
    check(JSON.stringify(await rows()) === JSON.stringify(['G-5', 'G-6', 'G-7', 'G-1', 'G-2']) || (await rows()).length === 8, `eight entries wait for the next review (${(await rows()).join(', ')})`);
    const worth = async (id) => squash(await p.locator(`[data-work="${id}"] .c-worth`).innerText());
    check(await worth('G-1') === '≈ $136 level 2', `G-1: 4 h at a suggested level 2 is about $136 (${await worth('G-1')})`);
    check(await worth('G-2') === '$57–$225 by level', `G-2: 3 h with no level runs $57 to $225 by level (${await worth('G-2')})`);
    check(squash(await p.locator('[data-work="G-6"] .c-hrs').innerText()) === '6 h + $38', 'G-6 shows its hours and its $38 expenses');
    check((await p.locator('[data-work="G-7"] [data-backed]').count()) === 1, 'G-7, an idea the Senate backed, says so');
    await p.locator('[data-work-tab="paid"]').click();
    check(squash(await p.locator('[data-work="G-4"] .c-worth').innerText()) === '$81.60 + 291 ARROW Paid · level 2', 'the Paid tab: G-4 paid $81.60 and 291 ARROW at level 2');
    await p.locator('[data-work-tab="waiting"]').click();

    // The project menu: every project by default, one at a time from the menu.
    check((await p.locator('[data-work-where]').innerText()).includes('Every project'), 'the project menu starts at Every project');
    await p.locator('[data-work-where]').click();
    await p.getByRole('menuitemradio', { name: /Quiver/ }).click();
    check(JSON.stringify(await rows()) === '["G-7"]', `Quiver alone: just G-7 (${(await rows()).join(', ')})`);
    await p.locator('[data-work-where]').click();
    await p.getByRole('menuitemradio', { name: /Every project/ }).click();
    check((await rows()).length === 8, 'and back to every project');
    await p.screenshot({ path: `${SHOTS}/board-1440.png`, fullPage: true });

    // Logging work: the form, what it expects to pay, and the new entry.
    await p.locator('[data-log-work]').click();
    const form = p.locator('[data-work-form]');
    const submit = form.locator('button[type="submit"]');
    check(await submit.isDisabled(), "Log it waits for a title and what you did");
    await form.locator('input[type="text"]').first().fill('Bench-tested the payload latch servo swap');
    await form.locator('textarea').fill('Swapped to the metal-gear servo, 200 drop cycles on the bench, results in the Quiver repo.');
    await form.locator('[data-work-place="quiver"]').click();
    await form.locator('[data-work-hours]').fill('5');
    await form.locator('[data-suggest="3"]').click();
    await form.locator('[data-work-blend]').selectOption('40');
    const expect = squash(await form.locator('[data-work-expect]').innerText());
    check(expect.startsWith('≈ $240') && expect.includes('$144 USDC') && expect.includes('1,440 ARROW'),
      `before logging, what it might come to: 5 h at level 3 is $240, $144 USDC and 1,440 ARROW at 40% (${expect.slice(0, 80)})`);
    await form.locator('[data-work-expense]').fill('12');
    check((await form.locator('input[type="text"]').count()) === 2, 'expenses ask what they were for');
    await submit.click();
    await p.locator('[data-work-form]').waitFor({ state: 'detached' });
    const fresh = (await rows()).find((id) => !/^G-([1-9]|1[0-3])$/.test(id));
    check(!!fresh && await tabCount('waiting') === 9 && await tabCount('mine') === 2, `the new entry (${fresh}) waits for the next review and is in Mine`);
    check(squash(await p.locator(`[data-work="${fresh}"]`).innerText()).includes('Quiver') && squash(await p.locator(`[data-work="${fresh}"] .c-hrs`).innerText()) === '5 h + $12',
      'in Quiver, with its hours and expenses');

    // "Log it" from a claim prefills the form: upkeep, done, titled, in its project.
    await board('&log=review&title=Reviewed%20project-quiver%20%23222&in=quiver');
    const pre = p.locator('[data-work-form]');
    check(await pre.isVisible() && await pre.locator('input[type="text"]').first().inputValue() === 'Reviewed project-quiver #222'
      && await pre.locator('[data-work-place="quiver"]').getAttribute('aria-checked') === 'true'
      && await pre.getByRole('radio', { name: 'Upkeep' }).getAttribute('aria-checked') === 'true'
      && await pre.getByRole('radio', { name: 'Done' }).getAttribute('aria-checked') === 'true',
    'a "Log it" link opens the form titled "Reviewed project-quiver #222", in Quiver, as upkeep that is done');
    await pre.getByRole('button', { name: 'Cancel' }).click();

    // An entry in the slide-out pane; your own has Your update.
    await p.locator('[data-work="G-6"]').click();
    await p.waitForURL(/work=G-6/);
    const peek = p.locator('[data-work-peek="G-6"]');
    await peek.waitFor();
    check((await p.locator('[data-work="G-6"]').getAttribute('class')).includes('on'), 'G-6 opens in the slide-out pane, its row marked');
    check((await peek.innerText()).includes('Claude API tokens for the log analysis') && (await p.locator('[data-review]').count()) === 0 && (await p.locator('[data-update]').count()) === 0,
      "the pane shows its expenses; outside the Senate there's no review, and it isn't yours to update");
    // The open pane covers the right of the board, so click a row by its title's end.
    const beside = { position: { x: 120, y: 16 } };
    await p.locator(`[data-work="${fresh}"]`).click(beside);
    await p.locator(`[data-work-peek="${fresh}"]`).waitFor();
    check((await p.locator('[data-update]').count()) === 1, 'your own entry has Your update');
    const upd = p.locator('[data-update]');
    await upd.locator('textarea').fill('Write-up is in the repo now.');
    await upd.locator('[data-save-update]').click();
    await p.locator(`[data-work-peek="${fresh}"] .updates`).waitFor();
    check((await p.locator(`[data-work-peek="${fresh}"] .updates`).innerText()).includes('Write-up is in the repo now.'), 'and an update goes into its history');

    // A click outside closes the pane; a click on another row switches it.
    await p.locator('[data-work="G-1"]').click(beside);
    await p.waitForURL(/work=G-1/);
    check(await p.locator('[data-work-peek="G-1"]').isVisible(), 'another row switches the pane to it');
    await p.mouse.click(300, 860);
    await p.waitForFunction(() => !location.hash.includes('work='), null, { timeout: 5000 }).catch(() => {});
    check(!(await p.evaluate(() => location.hash)).includes('work='), 'a click outside closes it');

    // The Senate review: level and hours make the sum, then a decision.
    await senate(true);
    await board('&work=G-6');
    const rev = p.locator('[data-review]');
    await rev.waitFor();
    check(await rev.locator('[data-level="4"]').getAttribute('aria-checked') === 'true' && await rev.locator('[data-pay-hours]').inputValue() === '6',
      "in the Senate, G-6's review starts at the level and hours it suggested: 4, 6 h");
    const sum = squash(await rev.locator('[data-pay-sum]').innerText());
    check(sum.includes('$384') && sum.includes('$230') && sum.includes('2,880'), `level 4 x 6 h = $384: $192 USDC + $38 expenses = $230, and 2,880 ARROW (${sum})`);
    check(squash(await rev.locator('[data-pay]').innerText()) === 'Approve $422', 'Approve $422, the work and the expenses');
    check(await rev.locator('[data-talk]').isDisabled() && await rev.locator('[data-decline]').isDisabled(), 'talking it over or declining needs a note');
    await rev.locator('[data-level="3"]').click();
    check(squash(await rev.locator('[data-pay-sum]').innerText()).includes('$288'), 'another level redoes the sum: level 3 x 6 h = $288');
    await rev.locator('[data-level="4"]').click();
    await rev.locator('[data-pay]').click();
    await p.locator('[data-review]').waitFor({ state: 'detached' });
    check((await p.locator('[data-work-worth]').innerText()).includes('Approved · level 4, 6 h') && (await p.locator('[data-work-peek="G-6"] .updates').innerText()).includes('Approved at level 4, 6 h: $192 USDC and 2,880 ARROW, plus $38 expenses.'),
      'approved: the pane says level 4, 6 h, and the history has the sum');
    check(await tabCount('paying') === 3 && await tabCount('paid') === 2 && await tabCount('waiting') === 8, 'G-6 moves from the next review to Being paid, with the two already in the Safe queue');

    await board('&work=G-1');
    await p.locator('[data-review] [data-back]').click();
    await p.locator('[data-work="G-1"] [data-backed]').waitFor();
    check((await p.locator('[data-work-peek="G-1"] .updates').innerText()).includes('Backed: go ahead.') && (await p.locator('[data-review] [data-back]').count()) === 0,
      'Back it: G-1 is backed, says so in its history, and the button goes');

    await board('&work=G-2');
    await p.locator('[data-review] textarea').fill('Which forum: Discourse or the GitHub discussions?');
    await p.locator('[data-review] [data-talk]').click();
    await p.waitForFunction(() => document.querySelector('[data-work-tab="talk"] .tn')?.textContent?.trim() === '3');
    check((await p.locator('[data-work-peek="G-2"] .updates').innerText()).includes('Which forum'), 'Talk it over: G-2 moves to To talk over with the note');

    await board('&work=G-5');
    await p.locator('[data-review] textarea').fill('Upkeep under an hour a week is part of the role.');
    await p.locator('[data-review] [data-decline]').click();
    await p.waitForFunction(() => document.querySelector('[data-work-tab="declined"] .tn')?.textContent?.trim() === '2');
    check((await p.locator('[data-work-peek="G-5"] .updates').innerText()).includes('Not for now: Upkeep under an hour'), 'Not for now: G-5 is declined with the reason');
    await senate(false);

    // A reload keeps it all (the demo keeps the board in this browser).
    await p.reload();
    await p.locator('[data-work-ledger]').waitFor();
    check(await tabCount('paying') === 3 && await tabCount('paid') === 2 && await tabCount('talk') === 3 && await tabCount('declined') === 2 && await tabCount('mine') === 2, 'after a reload: three being paid, two paid, three to talk over, two declined, two of yours');

    // Evidence (Gavin, Dec 17): links on an entry, and the nudge when a done one has none.
    await board('&work=G-6');
    check(squash(await p.locator('[data-evidence]').innerText()).includes('PR 41 · Arrow-air/longshot') && (await p.locator('[data-evidence-input]').count()) === 0,
      "G-6 lists its PR, and someone else's entry has no Add link");
    await board('&work=G-10');
    check((await p.locator('[data-work="G-10"] [data-no-evidence]').count()) === 1 && (await p.locator('[data-work="G-1"] [data-no-evidence]').count()) === 0,
      'your done G-10 says No evidence on its row; G-1, with links, does not');
    await p.locator('[data-bell]').click();
    check(squash(await p.locator('.bell .menu').innerText()).includes('Add evidence to “Welcome thread for new Discord members” before the Senate review'), 'the bell asks you to add evidence to G-10');
    await p.locator('[data-bell]').click();
    await p.locator('[data-evidence-input]').fill('not a link');
    check(await p.locator('[data-add-evidence]').isDisabled(), 'Add link waits for a real link');
    await p.locator('[data-evidence-input]').fill('github.com/Arrow-air/arrow-superapp/pull/70');
    check(squash(await p.locator('.addev .seen').innerText()) === 'PR 70 · Arrow-air/arrow-superapp', 'a pasted GitHub link reads as PR 70 · Arrow-air/arrow-superapp');
    await p.locator('[data-add-evidence]').click();
    await p.locator('[data-evidence] .evl a').waitFor();
    check((await p.locator('[data-work="G-10"] [data-no-evidence]').count()) === 0 && (await p.locator('[data-work-peek="G-10"] .updates').innerText()).includes('Linked evidence: PR 70'),
      'once linked, the nudge goes and the history says so');

    // Payouts (Gavin, Dec 17): a batch to sign, signing and executing it, then proposing the next.
    await p.goto(`${BASE}/`);
    await p.locator('[data-focus="tasks"]').waitFor();
    check((await p.locator('[data-to-sign]').count()) === 0, 'outside the Senate, no payout to sign');
    await senate(true);
    await p.locator('[data-to-sign="B-1"]').waitFor();
    check(squash(await p.locator('[data-to-sign="B-1"]').innerText()).includes('1 of 2 signed'), 'in the Senate, the Overview asks you to sign payout B-1, 1 of 2 signed');
    await p.locator('[data-to-sign="B-1"]').click();
    const b1 = p.locator('[data-batch="B-1"]');
    await b1.waitFor();
    check((await p.locator('[data-payout-ready] li').count()) === 1 && (await p.locator('[data-propose]').count()) === 1, 'the Treasury has G-6 ready to send');
    await b1.locator('[data-sign]').click();
    check(squash(await b1.locator('[data-sigs]').innerText()) === '2 of 2 signed' && (await b1.locator('[data-execute]').count()) === 1, 'signing makes 2 of 2, and it can be executed');
    await b1.locator('[data-execute]').click();
    await p.locator('[data-sent="B-1"]').waitFor();
    check((await p.locator('[data-to-sign]').count()) === 0, 'executed: B-1 is under Sent');
    await p.locator('[data-propose]').click();
    const b2 = p.locator('[data-batch="B-2"]');
    await b2.waitFor();
    check(squash(await b2.locator('[data-sigs]').innerText()) === '1 of 2 signed' && (await b2.locator('[data-sign]').count()) === 0, 'proposing G-6 makes B-2, signed by you, 1 of 2');
    await p.goto(`${BASE}/`);
    await p.locator('[data-focus="tasks"]').waitFor();
    check((await p.locator('[data-to-sign]').count()) === 0, 'you signed B-2, so there is nothing for you to sign');
    await p.goto(`${BASE}/?s=treasury`);
    await b2.locator('[data-demo-sign]').click();
    await b2.locator('[data-execute]').click();
    await p.locator('[data-sent="B-2"]').waitFor();
    await board('&work=G-6');
    await p.locator('[data-work-tx]').waitFor();
    check(await tabCount('paying') === 0 && await tabCount('paid') === 5 && (await p.locator('[data-work-tx]').innerText()).includes('Sent in payout B-2'), 'G-6 is paid, and its pane names payout B-2 and its transaction');
    await senate(false);

    // Claims: the Overview's review queue, and "I'll take this" with "Log it".
    await p.goto(`${BASE}/`);
    const waitingCard = p.locator('[data-home-reviews]');
    await waitingCard.waitFor();
    const before = await waitingCard.locator('[data-review]').count();
    const firstKey = await waitingCard.locator('[data-review]').first().getAttribute('data-review');
    check(before > 0 && (await waitingCard.innerText()).includes('pull requests nobody has taken'), `the Overview lists pull requests nobody has taken (${before} shown)`);
    await waitingCard.locator(`[data-claim="review:${firstKey}"]`).click();
    await p.waitForFunction((k) => !document.querySelector(`[data-home-reviews] [data-review="${k}"]`), firstKey);
    check(true, 'taking one drops it from the list');
    await p.goto(`${BASE}/?s=reviews`);
    const mineClaim = p.locator(`[data-claim="review:${firstKey}"]`);
    await mineClaim.waitFor();
    check(await mineClaim.getAttribute('data-claim-state') === 'mine' && (await mineClaim.innerText()).includes("You're on it"), "the review queue shows it as yours, with the time left");
    const logHref = await mineClaim.locator('[data-claim-log]').getAttribute('href');
    check(/s=work/.test(logHref) && /log=review/.test(logHref) && /title=Reviewed/.test(logHref), `with Log it, to the Work board as a review (${decodeURIComponent(logHref)})`);
    check(new RegExp(`ref=${encodeURIComponent(firstKey).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(logHref) && /url=https/.test(logHref), 'and it carries the pull request it came from, with its link');
    await mineClaim.locator('[data-claim-log]').click();
    const lf = p.locator('[data-work-form]');
    await lf.waitFor();
    check((await lf.locator('input[type="text"]').first().inputValue()).startsWith('Reviewed '), 'Log it opens the form, titled');
    check(/^From the review of .+, so the claim links to this entry\./.test(squash(await lf.locator('[data-work-source]').innerText()).replace(/ Unlink$/, '')), 'the form says what it was logged from');
    await lf.locator('textarea').first().fill('Read it through, two comments on the limits, approved after the fix.');
    await lf.locator('button[type="submit"]').click();
    await p.waitForURL(/work=G-\d+/);
    const logged = decodeURIComponent(p.url()).match(/work=(G-\d+)/)[1];
    await p.locator(`[data-work-peek="${logged}"]`).waitFor();
    check(/^The review of /.test(await p.locator('[data-work-from]').innerText()) && /github\.com/.test(await p.locator('[data-work-from] a').getAttribute('href')),
      `${logged} keeps where it came from, linked to the pull request`);
    await p.goto(`${BASE}/?s=reviews`);
    const done = p.locator(`[data-claim="review:${firstKey}"]`);
    await done.waitFor();
    check(await done.getAttribute('data-claim-state') === 'logged' && squash(await done.innerText()) === `Logged as ${logged}` && /work=G-/.test(await done.locator('[data-claim-entry]').getAttribute('href')),
      `the claim now reads "Logged as ${logged}" and links to it`);
    await p.goto(`${BASE.replace(/#$/, '')}${logHref}`.replace('/#/#', '/#'));
    await p.locator('[data-work-form] [data-work-dup]').waitFor();
    check((await p.locator('[data-work-source]').innerText()).includes(`Already logged`) && await p.locator('[data-work-form] button[type="submit"]').isDisabled(),
      'logging it again is refused: the form names the entry and Log it stays off');

    // The bell: the Senate's decision on your entry, and a claim about to lapse.
    await senate(true);
    await board(`&work=${logged}`);
    await p.locator('[data-review] [data-back]').click();
    await p.locator(`[data-work="${logged}"] [data-backed]`).waitFor();
    await senate(false);
    await p.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('arrow.claims.v1') || '[]');
      c.push({ kind: 'review', ref: 'project-quiver#999', by: 'me', at: new Date(Date.now() - 2.8 * 864e5).toISOString(), until: new Date(Date.now() + 5 * 36e5).toISOString() });
      localStorage.setItem('arrow.claims.v1', JSON.stringify(c));
    });
    await p.goto(`${BASE}/`);
    await p.reload();
    await p.locator('[data-bell]').click();
    const bell = squash(await p.locator('.bell .menu').innerText());
    check(bell.includes('The Senate backed “Reviewed ') && bell.includes('Your claim on the review of project-quiver #999 lapses in 5 h'),
      'the bell has the Senate backing your entry, and your claim with 5 hours left');
    check(await p.locator('[data-bell]').getAttribute('aria-label') === 'Notifications', 'opening it marks them seen');
    await p.keyboard.press('Escape');

    // Another review, for a member: they can take it, and log it.
    await role('Member');
    await p.goto(`${BASE}/?s=reviews`);
    const other = p.locator('[data-claim^="review:"][data-claim-state="free"]').first();
    await other.waitFor();
    const otherKey = await other.getAttribute('data-claim');
    await other.click();
    const taken = p.locator(`[data-claim="${otherKey}"]`);
    check(await taken.getAttribute('data-claim-state') === 'mine' && (await taken.locator('[data-claim-log]').count()) === 1, 'a member can take one, with Log it');
    await taken.getByRole('button', { name: 'Let go' }).click();
    check(await taken.getAttribute('data-claim-state') === 'free', 'Let go frees it');
    await role('Lead');

    // A phone: the ledger fits, its Worth column lines up, the tabs stay one row.
    const ph = await ctx.newPage();
    ph.on('pageerror', (e) => errors.push(String(e)));
    await ph.setViewportSize({ width: 390, height: 844 });
    await ph.goto(`${BASE}/?s=work`);
    await ph.locator('[data-work-ledger]').waitFor();
    const fit = await ph.evaluate(() => {
      const worth = [...document.querySelectorAll('[data-work-ledger] [data-work] .c-worth')].map((e) => Math.round(e.getBoundingClientRect().left));
      const tabs = [...document.querySelectorAll('[data-work-tab]')].map((e) => Math.round(e.getBoundingClientRect().top));
      return { over: document.documentElement.scrollWidth > innerWidth, worth: new Set(worth).size, tabs: new Set(tabs).size };
    });
    check(!fit.over && fit.worth === 1 && fit.tabs === 1, `390 px: nothing spills sideways, the Worth column lines up, the tabs keep to one row (${JSON.stringify(fit)})`);
    await ph.screenshot({ path: `${SHOTS}/board-390.png`, fullPage: true });

    check(!errors.length, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  } catch (e) {
    console.log('FAIL', e.message.split('\n')[0]);
    failed++;
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
