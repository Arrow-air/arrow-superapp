// Arrow DAO in the demo build: the one-account cap (src/modules/governance/cap.ts)
// against the shared cases in e2e/cap-cases.json and on random sets; the
// switcher, the proposals by phase, a proposal's count against the quorum
// with a capped voter, voting with a linked wallet and changing the vote, a
// vote that hasn't opened (one account: it counts 0), opening and ending votes
// (demo buttons), a passed result, sitting out a proposal that pays your
// company, the 15,000 ARROW to propose, withdrawing, named choices,
// downloading the ballots, the public record (Arrow-air/dao-votes) linked from
// the closed sample and the rules, Reset demo, and a phone. Shots to
// /tmp/governance-shots.
// node e2e/governance.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const PORT = 4322;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/governance-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

// cap.ts as the app builds it (esbuild, from node_modules), loaded here.
function loadCap() {
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../src/modules/governance/cap.ts')], bundle: true, format: 'cjs', platform: 'node', write: false });
  const m = { exports: {} };
  new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
// Floats against the database's exact numbers: 1e-9 relative (a wei-sized floor for zeros).
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)) + 1e-12;

function capChecks() {
  const { capLevel, counted } = loadCap();
  const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'cap-cases.json'), 'utf8'));
  for (const c of cases) {
    const w = c.weights.map(Number);
    const at = capLevel(w, c.d);
    const atOk = c.wei || (c.capAt === null ? at === null : at !== null && close(at, Number(c.capAt)));
    const got = w.map((x) => counted(x, at));
    check(atOk && got.every((x, i) => close(x, Number(c.counted[i]))), `cap.ts: ${c.name} (cap at ${at === null ? 'none' : +at.toPrecision(12)})`);
  }
  // Random sets (seeded): nobody counts over 1/d of the total; a capped account holds
  // exactly 1/d; nobody over 1/d goes uncapped; fewer than d accounts count 0, d or
  // more count something; splitting the uncapped accounts doesn't move the level.
  let seed = 20261206;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bad = [];
  for (let i = 0; i < 2000; i++) {
    const d = 2 + (i % 3);
    const n = Math.floor(rnd() * 10);
    const w = Array.from({ length: n }, (_, j) => (i % 2 ? 1 + Math.floor(rnd() * 6) : j === 0 && rnd() < 0.5 ? 5e6 + rnd() * 1e7 : rnd() < 0.15 ? 0 : rnd() * 2e6));
    const at = capLevel(w, d);
    const got = w.map((x) => counted(x, at));
    const total = got.reduce((a, b) => a + b, 0);
    const pos = w.filter((x) => x > 0).length;
    const why = [];
    if (total > 0 && got.some((x) => x > (total / d) * (1 + 1e-12))) why.push('someone counts over 1/d');
    if (at !== null && at > 0 && !close(at * d, total)) why.push('a capped account is not exactly 1/d');
    if (at === null && total > 0 && Math.max(...w) * d > total * (1 + 1e-12)) why.push('over 1/d but not capped');
    if (pos > 0 && pos < d && at !== 0) why.push(`fewer than ${d} accounts but not 0`);
    if (pos >= d && !(total > 0)) why.push(`${d} or more accounts but nothing counts`);
    if (at !== null && at > 0) {
      // Split every uncapped account in two: the level stays.
      const split = w.flatMap((x) => (x > at ? [x] : [x / 2, x / 2]));
      const at2 = capLevel(split, d);
      if (at2 === null || !close(at2, at)) why.push(`splitting moved the level (${at} to ${at2})`);
    }
    if (why.length) bad.push(`${JSON.stringify(w)} d=${d}: ${why.join(', ')}`);
  }
  check(!bad.length, `cap.ts on 2,000 random sets: nobody over a share, capped exactly at it, under three accounts count 0, splits don't move it${bad.length ? `: ${bad.slice(0, 3).join(' | ')}` : ''}`);
}

(async () => {
  capChecks();
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());
    const text = () => p.locator('body').innerText();

    // The app tabs, and the proposals by phase.
    await p.goto(`${BASE}/quiver/overview/v1-1`);
    await p.locator('[data-app-menu]').click();
    await p.getByRole('menuitemradio', { name: /DAO Voting/ }).click();
    await p.waitForURL(/\/dao\/proposals/, { timeout: 10000 });
    await p.locator('[data-proposal]').first().waitFor({ timeout: 10000 });
    const list = await p.locator('[data-proposals]').innerText();
    check(/Voting now\s*1/.test(list) && /Opening soon\s*3/.test(list) && /Closed\s*5/.test(list), 'the switcher opens Arrow DAO: one proposal voting, three opening, five closed or withdrawn');
    check(list.includes('15,000 ARROW to propose') && list.includes('2M quorum') && (await p.locator('[data-sample-note]').count()) === 1, 'the rules are on the page, and the sample is labelled');
    check(list.includes('No account over a third, so at least three accounts') && (await p.locator('[data-cap-chip]').getAttribute('title')) === 'No account counts for more than a third of the ARROW counted, so a vote needs at least three accounts.', 'and the cap: a third at most, so at least three accounts');
    check(list.includes('Every closed vote is copied to a public record.') && (await p.locator('[data-archive-link]').getAttribute('href')) === 'https://github.com/Arrow-air/dao-votes',
      'and that every closed vote is copied to a public record, linked');
    check(/Passed · For 2\.04M · 2\.04M counted/.test(await p.locator('[data-proposal="P-2"]').innerText()), 'closed P-2 passed on the capped count (2.04M counted)');
    check(!(await p.locator('footer.footer').innerText()).includes('GitHub data'), 'no GitHub line in the footer here');
    const side = await p.locator('aside.sidebar').innerText();
    check(/Voting now\s*1/.test(side) && side.includes('New proposal'), 'the sidebar counts them by phase');
    await p.screenshot({ path: `${SHOTS}/list-1440.png`, fullPage: true });

    // The closed sample links its public record.
    await p.goto(`${BASE}/dao/proposals/P-2`);
    await p.locator('[data-proposal-page]').waitFor();
    const rec = p.locator('[data-public-record]');
    check((await rec.locator('a').getAttribute('href')) === 'https://github.com/Arrow-air/dao-votes/blob/main/proposals/P-2.json'
      && (await rec.innerText()).replace(/\s+/g, ' ').trim() === "Public record: github.com/Arrow-air/dao-votes Archived within about 15 minutes of closing, never rewritten. Anyone can check it. Samples aren't archived.",
    'closed sample P-2: "Public record: github.com/Arrow-air/dao-votes", linking proposals/P-2.json, and what that means');
    await p.goto(`${BASE}/dao/proposals`);
    await p.locator('[data-proposal]').first().waitFor();

    // A proposal: the count and the quorum, and no vote without ARROW.
    await p.locator('[data-proposal="P-1"]').click();
    await p.locator('[data-proposal-page]').waitFor();
    const q1 = await p.locator('[data-quorum]').innerText();
    await p.getByRole('tab', { name: /^Votes/ }).click();
    check(q1.includes('2.07M of 2M quorum: reached') && (await p.locator('[data-ballots] tbody tr').count()) === 5, 'P-1: 2.07M counted of a 2M quorum (2.53M before the cap), five ballots');
    const diego = p.locator('[data-ballots] tbody tr', { hasText: 'Diego' });
    check((await diego.locator('td.num').innerText()).replace(/\s+/g, ' ') === '1.15M counts as 690K' && (await p.locator('[data-vote-chart]').count()) === 1 && (await p.locator('[data-counts-as]').count()) === 1, "a capped ballot: Diego's 1.15M counts as 690K, a third; nobody else is capped");
    const rule = await p.locator('[data-count-rule]').innerText();
    check(rule.includes('No account counts for more than a third of the ARROW counted; one with more counts as exactly a third.') && rule.includes("fewer than three accounts can't pass a vote"), 'under the count: the cap, and that fewer than three accounts can\'t pass a vote');
    await p.getByRole('tab', { name: /^Overview/ }).click();
    check((await p.locator('[data-cap-now]').innerText()) === 'One account over a third counts as 690K: 2.07M of the 2.53M ARROW voted counts.', 'and what it does here: one account over a third, 2.07M of 2.53M counts');
    check((await p.locator('[data-no-weight]').count()) === 1, 'no linked ARROW: no vote, and a way to link a wallet');
    check((await p.locator('[data-public-record]').count()) === 0, 'no public record while the vote is open');

    // Link a sample wallet from here and vote.
    await p.locator('[data-your-vote]').getByRole('button', { name: 'Link a wallet' }).click();
    await p.locator('[data-sample-wallet]').click();
    await p.locator('[data-linked]').waitFor({ timeout: 10000 });
    await p.getByRole('button', { name: 'Done' }).click();
    await p.locator('[data-my-weight]').waitFor({ timeout: 5000 });
    check((await p.locator('[data-my-weight]').innerText()).includes('25,000 ARROW'), 'the sample wallet gives 25,000 ARROW to vote with');
    await p.locator('label.opt', { hasText: 'For' }).click();
    await p.getByPlaceholder('Why (optional, public)').fill('Testing the demo');
    await p.locator('[data-cast]').click();
    await p.locator('[data-voted]').waitFor();
    const for1 = await p.locator('[data-choice="For"]').innerText();
    const q2 = await p.locator('[data-quorum]').innerText();
    const cap2 = await p.locator('[data-my-cap]').count();
    await p.getByRole('tab', { name: /^Votes/ }).click();
    check((await p.locator('[data-ballots]').innerText()).includes('You') && for1.includes('1.78M'), 'the vote is in: You, and For grows by 37,500: your 25,000 and half of it again on the capped 1.15M');
    check((await diego.locator('[data-counts-as]').innerText()) === 'counts as 703K' && q2.includes('2.11M of 2M quorum') && cap2 === 0, 'the cap rises with every vote: 1.15M now counts as 703K; yours counts in full');
    await p.getByRole('tab', { name: /^Overview/ }).click();
    await p.locator('label.opt', { hasText: 'Against' }).click();
    await p.locator('[data-cast]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-choice="Against"]').innerText()).includes('330K') && (await p.locator('[data-cast]').innerText()).includes('Change my vote'), 'changing it moves the weight');
    await p.screenshot({ path: `${SHOTS}/proposal-1440.png`, fullPage: true });

    // A vote that hasn't opened.
    await p.goto(`${BASE}/dao/proposals/P-3`);
    // P-1 was open in the side pane: let it finish sliding out.
    await p.locator('[data-peek]').waitFor({ state: 'detached' });
    await p.locator('[data-proposal-page]').waitFor();
    check(await p.locator('[data-cast]').isDisabled() && (await p.locator('[data-your-vote]').innerText()).includes('Voting opens in'), 'P-3 opens tomorrow: no voting yet');
    await p.locator('[data-demo-open]').click();
    await p.locator('label.opt', { hasText: 'Copper' }).click();
    await p.locator('[data-cast]').click();
    await p.locator('[data-voted]').waitFor();
    check((await p.locator('[data-voted]').innerText()).includes('Copper'), 'opened (demo): a vote for Copper');
    await p.waitForTimeout(200);
    check((await p.locator('[data-choice="Copper"] .cval').innerText()) === '0 0%' && (await p.locator('[data-quorum]').innerText()).startsWith('0 of 2M quorum')
      && (await p.locator('[data-cap-now]').innerText()) === 'Fewer than three accounts with ARROW have voted, so nothing counts yet.'
      && (await p.locator('[data-my-cap]').innerText()) === 'Your vote counts as 0 under the cap.', 'one account voting: it counts 0, and the page says why');

    // Ending a vote: passed.
    await p.goto(`${BASE}/dao/proposals/P-1`);
    await p.locator('label.opt', { hasText: 'For' }).click();
    await p.locator('[data-cast]').click();
    await p.locator('[data-demo-close]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-outcome-label]').innerText()) === 'Passed' && await p.locator('[data-cast]').isDisabled(), 'ended (demo): Passed, and voting is closed');

    // A proposal that pays your company: you sit out.
    await p.goto(`${BASE}/dao/proposals/new`);
    await p.locator('[data-new-proposal-page]').waitFor();
    check((await p.locator('[data-propose-weight]').innerText()).includes('25,000 ARROW.'), 'New proposal: your 25,000 ARROW, enough to propose');
    check((await p.locator('[data-new-rules]').innerText()).includes('No account counts for more than a third of the ARROW counted, so it needs at least three accounts voting.'), 'New proposal says the cap too');
    await p.getByLabel("A company you're part of").fill('Costa Fabrication');
    await p.getByRole('button', { name: 'Add', exact: true }).click();
    await p.locator('[data-my-companies]').waitFor();
    await p.getByPlaceholder('What it decides, in one line').fill('Pay Costa Fabrication for brackets');
    await p.locator('label.opt', { hasText: 'Funding' }).click();
    await p.getByLabel('Companies it pays').fill('Costa Fabrication');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-10/, { timeout: 10000 });
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-outcome-label]').innerText()) === 'Opening soon' && (await p.locator('[data-pays]').innerText()).includes('Costa Fabrication'), 'it becomes P-10, opening tomorrow, and says whom it pays');
    await p.locator('[data-demo-open]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-recused]').innerText()).includes('P-10 pays Costa Fabrication, so you sit out this one'), "you sit out: it pays your company");

    // Withdrawing your own before it opens; named choices; the ballots download.
    await p.goto(`${BASE}/dao/proposals/new`);
    await p.getByPlaceholder('What it decides, in one line').fill('Which cell for PT3');
    await p.locator('label.opt', { hasText: 'Engineering' }).click();
    await p.getByLabel('Named choices instead of For, Against, Abstain').check();
    await p.getByLabel('Choice 1').fill('BAK 65E');
    await p.getByLabel('Choice 2').fill('Molicel P45B');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-11/, { timeout: 10000 });
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-choice="BAK 65E"]').count()) === 1 && (await p.locator('[data-choice="Molicel P45B"]').count()) === 1, 'named choices show as the choices');
    await p.locator('[data-withdraw]').click();
    await p.locator('[data-withdraw-confirm]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-outcome-label]').innerText()) === 'Withdrawn', 'its author withdraws it before voting opens');
    await p.getByRole('tab', { name: /^Votes/ }).click();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-download]').click()]);
    const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(dl.suggestedFilename() === 'P-11-ballots.json' && data.proposal.id === 'P-11' && Array.isArray(data.weights), 'Download the ballots gives the proposal, its weights and ballots as JSON');

    // Under 15,000: no proposing. Reset demo brings the sample back.
    await p.getByRole('button', { name: /^Demo/ }).click();
    await p.getByRole('button', { name: 'Reset demo' }).click();
    await p.waitForTimeout(300);
    await p.goto(`${BASE}/dao/proposals/new`);
    await p.locator('[data-new-proposal-page]').waitFor();
    await p.getByPlaceholder('What it decides, in one line').fill('Too small');
    check((await p.locator('[data-propose-weight]').innerText()).includes('short of 15,000') && await p.locator('[data-publish]').isDisabled(), 'with no wallet: short of 15,000, and Publish stays off');
    await p.goto(`${BASE}/dao/proposals`);
    await p.locator('[data-proposal]').first().waitFor();
    check((await p.locator('[data-proposal]').count()) === 9, 'Reset demo puts the nine sample proposals back');
    await ctx.close();

    // A phone.
    const ph = await b.newPage({ viewport: { width: 390, height: 844 } });
    ph.on('pageerror', (e) => errors.push(String(e)));
    for (const [path, shot] of [['/dao/proposals', 'list-390'], ['/dao/proposals/P-1', 'proposal-390'], ['/dao/proposals/new', 'new-390']]) {
      await ph.goto(`${BASE}${path}`);
      await ph.waitForTimeout(700);
      const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `no sideways scroll at 390 px on ${path} (${over}px)`);
      await ph.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
    }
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
