// Arrow DAO in the demo build: the switcher, the proposals by phase, a
// proposal's count against the quorum, voting with a linked wallet and
// changing the vote, a vote that hasn't opened, opening and ending votes (demo
// buttons), a passed result, sitting out a proposal that pays your company,
// the 15,000 ARROW to propose, withdrawing, named choices, downloading the
// ballots, Reset demo, and a phone. Shots to /tmp/governance-shots.
// node e2e/governance.cjs
const { chromium } = require('playwright-core');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const PORT = 4322;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/governance-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());
    const text = () => p.locator('body').innerText();

    // The switcher, and the proposals by phase.
    await p.goto(`${BASE}/quiver/overview/v1-1`);
    await p.getByRole('button', { name: 'Project' }).click();
    await p.getByRole('menuitemradio', { name: /Arrow DAO/ }).click();
    await p.waitForURL(/\/dao\/proposals/, { timeout: 10000 });
    await p.locator('[data-proposal]').first().waitFor({ timeout: 10000 });
    const list = await p.locator('[data-proposals]').innerText();
    check(/Voting now\s*1/.test(list) && /Opening soon\s*1/.test(list) && /Closed\s*1/.test(list), 'the switcher opens Arrow DAO: one proposal voting, one opening, one closed');
    check(list.includes('15,000 ARROW to propose') && list.includes('2M quorum') && (await p.locator('[data-sample-note]').count()) === 1, 'the rules are on the page, and the sample is labelled');
    check(!(await p.locator('footer.footer').innerText()).includes('GitHub data'), 'no GitHub line in the footer here');
    const side = await p.locator('aside.sidebar').innerText();
    check(/Voting now\s*1/.test(side) && side.includes('New proposal'), 'the sidebar counts them by phase');
    await p.screenshot({ path: `${SHOTS}/list-1440.png`, fullPage: true });

    // A proposal: the count and the quorum, and no vote without ARROW.
    await p.locator('[data-proposal="P-1"]').click();
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-quorum]').innerText()).includes('2.53M of 2M quorum: reached') && (await p.locator('[data-ballots] tbody tr').count()) === 5, 'P-1: 2.53M of a 2M quorum, five ballots');
    check((await p.locator('[data-no-weight]').count()) === 1, 'no linked ARROW: no vote, and a way to link a wallet');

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
    check((await p.locator('[data-ballots]').innerText()).includes('You') && (await p.locator('[data-choice="For"]').innerText()).includes('2.23M'), 'the vote is in: You, and For grows by 25,000');
    await p.locator('label.opt', { hasText: 'Against' }).click();
    await p.locator('[data-cast]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-choice="Against"]').innerText()).includes('330K') && (await p.locator('[data-cast]').innerText()).includes('Change my vote'), 'changing it moves the weight');
    await p.screenshot({ path: `${SHOTS}/proposal-1440.png`, fullPage: true });

    // A vote that hasn't opened.
    await p.goto(`${BASE}/dao/proposals/P-3`);
    await p.locator('[data-proposal-page]').waitFor();
    check(await p.locator('[data-cast]').isDisabled() && (await p.locator('[data-your-vote]').innerText()).includes('Voting opens in'), 'P-3 opens tomorrow: no voting yet');
    await p.locator('[data-demo-open]').click();
    await p.locator('label.opt', { hasText: 'Copper' }).click();
    await p.locator('[data-cast]').click();
    await p.locator('[data-voted]').waitFor();
    check((await p.locator('[data-voted]').innerText()).includes('Copper'), 'opened (demo): a vote for Copper');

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
    await p.getByLabel("A company you're part of").fill('Costa Fabrication');
    await p.getByRole('button', { name: 'Add', exact: true }).click();
    await p.locator('[data-my-companies]').waitFor();
    await p.getByPlaceholder('What it decides, in one line').fill('Pay Costa Fabrication for brackets');
    await p.locator('label.opt', { hasText: 'Funding' }).click();
    await p.getByLabel('Companies it pays').fill('Costa Fabrication');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-4/, { timeout: 10000 });
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-outcome-label]').innerText()) === 'Opening soon' && (await p.locator('[data-pays]').innerText()).includes('Costa Fabrication'), 'it becomes P-4, opening tomorrow, and says whom it pays');
    await p.locator('[data-demo-open]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-recused]').innerText()).includes('P-4 pays Costa Fabrication, so you sit out this one'), "you sit out: it pays your company");

    // Withdrawing your own before it opens; named choices; the ballots download.
    await p.goto(`${BASE}/dao/proposals/new`);
    await p.getByPlaceholder('What it decides, in one line').fill('Which cell for PT3');
    await p.locator('label.opt', { hasText: 'Engineering' }).click();
    await p.getByLabel('Named choices instead of For, Against, Abstain').check();
    await p.getByLabel('Choice 1').fill('BAK 65E');
    await p.getByLabel('Choice 2').fill('Molicel P45B');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-5/, { timeout: 10000 });
    await p.locator('[data-proposal-page]').waitFor();
    check((await p.locator('[data-choice="BAK 65E"]').count()) === 1 && (await p.locator('[data-choice="Molicel P45B"]').count()) === 1, 'named choices show as the choices');
    await p.locator('[data-withdraw]').click();
    await p.locator('[data-withdraw-confirm]').click();
    await p.waitForTimeout(200);
    check((await p.locator('[data-outcome-label]').innerText()) === 'Withdrawn', 'its author withdraws it before voting opens');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-download]').click()]);
    const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(dl.suggestedFilename() === 'P-5-ballots.json' && data.proposal.id === 'P-5' && Array.isArray(data.weights), 'Download the ballots gives the proposal, its weights and ballots as JSON');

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
    check((await p.locator('[data-proposal]').count()) === 3, 'Reset demo puts the three sample proposals back');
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
