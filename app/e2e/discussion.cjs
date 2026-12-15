// Markdown proposals and the discussion under them, in the demo build (Thomas,
// Dec 7 2026): the sample proposal's Markdown on the page (headings under the
// title, a table, a quote, a link naming its site); the discussion with the
// sample comments, replies under what they answer, the proposer marked, counts
// on the list; commenting in Markdown (the toolbar, Preview, ⌘Enter), a reply,
// editing (shows "edited"), deleting your own (a placeholder stays for the
// replies under it), a lead removing someone else's, saying why; a link to one
// comment; HTML and javascript: links in a comment show as text and run
// nothing; Download the discussion; a draft that survives a reload; a new
// proposal written in Markdown with Preview, and its long body shown in full on the
// page; Reset demo; and a phone. Shots to /tmp/discussion-shots.
// node e2e/discussion.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4323;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/discussion-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-discussion-'));
  const env = { ...process.env };
  delete env.VITE_SUPABASE_URL; delete env.VITE_SUPABASE_PUBLISHABLE_KEY;
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'ignore', env });
  const srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://127.0.0.1:${PORT}`, '--no-clipboard'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fixedPrices(b);
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('dialog', (d) => d.accept());
    await p.addInitScript(() => { window.__xss = 0; window.alert = () => { window.__xss++; }; });

    // The list counts each proposal's comments.
    await p.goto(`${BASE}/dao/proposals`);
    await p.locator('[data-proposal]').first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(300);
    check((await p.locator('[data-proposal="P-1"]').innerText()).includes('· 4 comments') && (await p.locator('[data-proposal="P-2"]').innerText()).includes('· 1 comment')
      && !(await p.locator('[data-proposal="P-3"]').innerText()).includes('comment'), 'the list counts comments: P-1 4, P-2 1, P-3 none');

    // A proposal written in Markdown.
    await p.goto(`${BASE}/dao/proposals/P-1`);
    await p.locator('[data-proposal-page]').waitFor();
    const body = p.locator('[data-proposal-body] [data-md]');
    check((await body.locator('h3', { hasText: 'What changes' }).count()) === 1 && (await body.locator('h3', { hasText: 'Why' }).count()) === 1 && (await body.locator('h1, h2').count()) === 0, "the body's headings sit under the page's: its ## is an h3");
    check((await body.locator('li strong', { hasText: 'Where:' }).count()) === 1 && (await body.locator('table th').count()) === 3 && (await body.locator('blockquote').count()) === 1, 'a list with bold, a table, a quote');
    const notes = body.locator('a', { hasText: 'token-voting notes' });
    check((await notes.getAttribute('target')) === '_blank' && (await notes.getAttribute('rel')) === 'noopener noreferrer nofollow ugc'
      && (await body.innerText()).includes('token-voting notes (github.com)'), 'a link opens apart and names the site it goes to');
    check((await p.locator('[data-md-more]').count()) === 0, 'a short proposal isn\'t folded');

    // The discussion, on its tab.
    await p.getByRole('tab', { name: /^Discussion/ }).click();
    const d = p.locator('[data-discussion]');
    check((await d.locator('[data-comment-count]').innerText()) === '4' && (await d.locator('[data-comment-id]').count()) === 4, 'Discussion 4: the sample comments');
    const omar = d.locator('[data-comment-id="pc-s1"]');
    check((await omar.locator('[data-comment-id="pc-s2"]').count()) === 1, 'a reply sits under the comment it answers');
    check((await d.locator('[data-comment-id="pc-s2"] [data-proposer-tag]').count()) === 1 && (await omar.locator(':scope > .pc-head [data-proposer-tag]').count()) === 0, "the proposer's comment is marked Proposer");
    check((await omar.locator(':scope > .md-wrap strong', { hasText: 'Snapshot Plus' }).count()) === 1 && (await d.locator('[data-comment-id="pc-s3"] ol li').count()) === 3, 'comments are Markdown too: bold, a numbered list');
    await p.screenshot({ path: `${SHOTS}/proposal-1440.png`, fullPage: true });
    await d.screenshot({ path: `${SHOTS}/discussion-1440.png` });

    // Commenting: the toolbar, Preview, then Comment.
    const box = d.locator('form.compose');
    const input = box.locator('[data-md-input]');
    await input.fill('Three things:\n- the cap\n- the quorum\nand the record');
    await input.evaluate((el) => el.setSelectionRange(0, 5)); // "Three"
    await box.locator('[data-md-tool="bold"]').click();
    check((await input.inputValue()).startsWith('**Three** things:'), 'the Bold button wraps the selection');
    await input.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    check((await input.inputValue()).startsWith('Three things:'), 'and undo takes it back');
    await input.evaluate((el) => el.setSelectionRange(0, 5));
    await box.locator('[data-md-tool="bold"]').click();
    await box.locator('[data-md-preview]').click();
    const prev = box.locator('[data-md-preview-pane]');
    check((await prev.locator('strong', { hasText: 'Three' }).count()) === 1 && (await prev.locator('li').count()) === 2, 'Preview shows it as it will look');
    await box.locator('[data-md-write]').click();
    await box.locator('[data-comment-send]').click();
    await p.waitForTimeout(300);
    const mine = d.locator('[data-comment-id]').last();
    check((await d.locator('[data-comment-count]').innerText()) === '5' && (await mine.locator('[data-comment-author]').innerText()) === 'You'
      && (await mine.locator('strong', { hasText: 'Three' }).count()) === 1 && (await input.inputValue()) === '', 'Comment: it\'s there, as You, formatted, and the box is empty');

    // ⌘Enter sends a reply under someone's comment.
    const tomasz = d.locator('[data-comment-id="pc-s3"]');
    await tomasz.locator(':scope > .pc-acts [data-comment-reply]').click();
    const reply = tomasz.locator(':scope > form.pc-form [data-md-input]');
    await reply.waitFor();
    check(await reply.evaluate((el) => el === document.activeElement), 'Reply opens a box with the cursor in it');
    await reply.fill('Agreed. The `rules` are on every proposal.');
    await reply.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
    await p.waitForTimeout(300);
    const myReply = tomasz.locator('.pc-kids [data-comment-id]', { hasText: 'Agreed.' });
    check((await myReply.count()) === 1 && (await myReply.locator('code', { hasText: 'rules' }).count()) === 1, '⌘Enter sends a reply, under the comment it answers');

    // Editing your own.
    const myId = await myReply.getAttribute('data-comment-id');
    const mineNow = d.locator(`[data-comment-id="${myId}"]`);
    await mineNow.locator('[data-comment-edit]').click();
    await mineNow.locator('[data-md-input]').fill('Agreed. The `rules` are kept on every proposal.');
    await mineNow.locator('[data-comment-save]').click();
    await p.waitForTimeout(300);
    const edited = d.locator(`[data-comment-id="${myId}"]`);
    check((await edited.innerText()).includes('kept on every proposal') && (await edited.locator('[data-edited]').count()) === 1, 'an edit shows, marked edited');
    check((await d.locator('[data-comment-id="pc-s1"] [data-comment-edit]').count()) === 0, "no Edit on someone else's comment");

    // Deleting your own: with a reply under it, a placeholder stays.
    const top = d.locator('[data-comment-id]').filter({ hasText: 'Three things' }).first();
    const topId = await top.getAttribute('data-comment-id');
    await top.locator(':scope > .pc-acts [data-comment-reply]').click();
    await top.locator(':scope > form.pc-form [data-md-input]').fill('A reply to keep');
    await top.locator(':scope > form.pc-form [data-reply-send]').click();
    await p.waitForTimeout(300);
    await top.locator(':scope > .pc-acts [data-comment-delete="own"]').click();
    check((await top.locator(':scope > .pc-acts .confirm').innerText()).includes('Its replies stay.'), 'deleting one with replies says they stay');
    await top.locator(':scope > .pc-acts [data-comment-delete-confirm]').click();
    await p.waitForTimeout(300);
    const gone = d.locator(`[data-comment-id="${topId}"]`);
    check((await gone.locator(':scope > .pc-head [data-comment-gone]').innerText()) === 'Deleted' && !(await gone.innerText()).includes('Three things') && (await gone.innerText()).includes('A reply to keep'),
      'Deleted: the words go, the reply under it stays');
    // A leaf you delete disappears.
    const keep = gone.locator('[data-comment-id]', { hasText: 'A reply to keep' });
    await keep.locator('[data-comment-delete="own"]').click();
    await keep.locator('[data-comment-delete-confirm]').click();
    await p.waitForTimeout(300);
    check((await d.locator(`[data-comment-id="${topId}"]`).count()) === 0, 'with nothing left under it, a deleted comment goes entirely');

    // A lead removes someone else's comment, saying why.
    check((await d.locator('[data-comment-id="pc-s4"] [data-comment-delete]').count()) === 0, "a member can't delete someone else's comment");
    await p.locator('button.trigger', { hasText: 'Demo' }).click();
    await p.getByRole('radio', { name: 'Lead' }).click();
    await p.keyboard.press('Escape');
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    const hannah = d.locator('[data-comment-id="pc-s4"]');
    await hannah.locator('[data-comment-delete="remove"]').click();
    await hannah.locator('[data-comment-delete-confirm]').click();
    check((await hannah.locator('[data-comment-error]').innerText()).includes('Say why'), 'a lead must say why');
    await hannah.locator('[data-remove-why]').fill('Off topic');
    await hannah.locator('[data-comment-delete-confirm]').click();
    await p.waitForTimeout(300);
    check((await d.locator('[data-comment-id="pc-s4"]').count()) === 0 && (await d.locator('[data-comment-count]').innerText()) === '4', 'a removed comment with no replies goes; the count drops');
    // Removing one with a reply leaves the reason in its place.
    await omar.locator(':scope > .pc-acts [data-comment-delete="remove"]').click();
    await omar.locator(':scope > .pc-acts [data-remove-why]').fill('Spam');
    await omar.locator(':scope > .pc-acts [data-comment-delete-confirm]').click();
    await p.waitForTimeout(300);
    check((await d.locator('[data-comment-id="pc-s1"] > .pc-head [data-comment-gone]').innerText()) === 'Removed by a lead: Spam', '"Removed by a lead: Spam" stands in its place, above the reply');
    await p.locator('button.trigger', { hasText: 'Demo' }).click();
    await p.getByRole('radio', { name: 'Member' }).click();
    await p.locator('body').click({ position: { x: 5, y: 5 } });

    // HTML and javascript: links in a comment are text; nothing runs.
    await input.fill('<img src=x onerror="alert(1)"> <script>alert(2)</script> [click me](javascript:alert(3)) <a href="javascript:alert(4)">a</a>');
    await box.locator('[data-comment-send]').click();
    await p.waitForTimeout(400);
    const evil = d.locator('[data-comment-id]').last();
    check((await evil.innerText()).includes('<img src=x onerror="alert(1)">') && (await evil.locator('img, script').count()) === 0, 'HTML in a comment shows as text');
    check((await evil.locator('[data-md] a').count()) === 0 && (await evil.innerText()).includes('[click me](javascript:alert(3))'), 'a javascript: link stays text');
    for (const a of await d.locator('a').all()) await a.hover().catch(() => {});
    check((await p.evaluate(() => window.__xss)) === 0, 'nothing ran');

    // A link to one comment.
    await d.locator('[data-comment-id="pc-s3"] > .pc-head a.when').click();
    await p.waitForTimeout(500);
    check(/[?&]c=pc-s3/.test(p.url()) && (await d.locator('[data-comment-id="pc-s3"].hl').count()) === 1, "a comment's time links to it, and it's marked when opened");

    // Download the discussion.
    const [dl] = await Promise.all([p.waitForEvent('download'), d.locator('[data-download-discussion]').click()]);
    const md = fs.readFileSync(await dl.path(), 'utf8');
    check(dl.suggestedFilename() === 'P-1-discussion.md' && md.startsWith('# P-1: Sample: ratify') && md.includes('**Tomasz Wiśniewski**') && md.includes('> **You**')
      && md.includes('*Removed by a lead: Spam*'), 'Download the discussion: one Markdown file, replies quoted under what they answer');

    // A draft survives a reload.
    await input.fill('Half a thought');
    await p.waitForTimeout(200);
    await p.reload();
    await p.locator('[data-discussion]').waitFor();
    await p.waitForTimeout(300);
    check((await p.locator('form.compose [data-md-input]').inputValue()) === 'Half a thought' && (await p.locator('[data-comment-id="pc-s1"] [data-comment-gone]').count()) === 1, 'after a reload: the draft is still in the box, and the discussion as it was');
    await p.locator('form.compose [data-md-input]').fill('');

    // A new proposal in Markdown, with Preview; its long body shows in full (Thomas, Dec 7: no fold).
    await p.goto(`${BASE}/you`);
    await p.goto(`${BASE}/dao/proposals/P-1`);
    await p.locator('[data-your-vote]').getByRole('button', { name: 'Link a wallet' }).click();
    await p.locator('[data-sample-wallet]').click();
    await p.locator('[data-linked]').waitFor({ timeout: 10000 });
    await p.getByRole('button', { name: 'Done' }).click();
    await p.goto(`${BASE}/dao/proposals/new`);
    await p.locator('[data-new-proposal-page]').waitFor();
    await p.getByPlaceholder('What it decides, in one line').fill('Fund the Lagos node, in Markdown');
    const long = ['## Budget', '', '| Item | Cost |', '|:---|---:|', '| Setup | $8,500 |', '| Parts | $7,660 |', '', ...Array.from({ length: 30 }, (_, i) => `### Month ${i + 1}\n\nWork for month ${i + 1}, with **milestones** and a [report](https://dao.arrowair.com/t/160).\n`)].join('\n');
    const pin = p.locator('[data-new-proposal-page] [data-md-input]');
    await pin.fill(long);
    await p.locator('[data-new-proposal-page] [data-md-preview]').click();
    check((await p.locator('[data-new-proposal-page] [data-md-preview-pane] h3', { hasText: 'Budget' }).count()) === 1 && (await p.locator('[data-new-proposal-page] [data-md-preview-pane] td.al-r').count()) === 2, 'New proposal: Preview shows the Markdown as the page will');
    await p.locator('[data-publish]').click();
    await p.waitForURL(/\/dao\/proposals\/P-\d+$/, { timeout: 10000 });
    await p.locator('[data-proposal-page]').waitFor();
    const fullBody = p.locator('[data-proposal-body]');
    check((await p.locator('[data-proposal-body] [data-md-more]').count()) === 0 && !(await fullBody.evaluate((el) => el.classList.contains('folded')))
      && (await fullBody.evaluate((el) => { const md = el.querySelector('[data-md]'); return !md.style.maxHeight && md.scrollHeight <= md.clientHeight + 1; })), 'a long proposal shows in full: no fold, no Read the whole proposal');
    const last = p.locator('[data-proposal-body] h4', { hasText: 'Month 30' });
    await last.scrollIntoViewIfNeeded();
    check(await last.isVisible(), 'down to its last heading');
    await p.getByRole('tab', { name: /^Discussion/ }).click();
    check((await p.locator('[data-discussion] [data-no-comments]').count()) === 1, 'a new proposal: No comments yet');
    await p.screenshot({ path: `${SHOTS}/new-proposal-1440.png`, fullPage: true });

    // A phone.
    const ph = await ctx.newPage();
    await ph.setViewportSize({ width: 390, height: 844 });
    await ph.goto(`${BASE}/dao/proposals/P-1?tab=discussion`);
    await ph.locator('[data-discussion]').waitFor();
    await ph.waitForTimeout(400);
    const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over <= 0, `390 px: the page doesn't scroll sideways (${over})`);
    await ph.locator('[data-discussion]').scrollIntoViewIfNeeded();
    await ph.screenshot({ path: `${SHOTS}/proposal-390.png`, fullPage: true });
    await ph.locator('[data-discussion]').screenshot({ path: `${SHOTS}/discussion-390.png` });
    await ph.locator('[data-discussion] [data-comment-id="pc-s3"] > .pc-acts [data-comment-reply]').click();
    await ph.locator('[data-discussion] [data-comment-id="pc-s3"]').screenshot({ path: `${SHOTS}/reply-390.png` });

    // Reset demo puts the sample comments back.
    await p.goto(`${BASE}/dao/proposals/P-1`);
    await p.locator('button.trigger', { hasText: 'Demo' }).click();
    await p.getByRole('button', { name: 'Reset demo' }).click();
    await p.waitForTimeout(500);
    await p.goto(`${BASE}/dao/proposals/P-1?tab=discussion`);
    await p.locator('[data-discussion]').waitFor();
    await p.waitForTimeout(300);
    check((await p.locator('[data-discussion] [data-comment-count]').innerText()) === '4' && (await p.locator('[data-comment-id="pc-s1"] [data-comment-gone]').count()) === 0, 'Reset demo: the four sample comments again');

    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
