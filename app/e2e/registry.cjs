// Walks the registry's newcomer side against a built demo dist (no Supabase
// env): joining from a ref link to the member card (a name and a look, then one
// sentence to fill in), with its validation and a reload in the middle, the
// quiet top bar and its way out, the optional sections on the dashboard after
// it, "just following" skipping the skills, editing a finished profile; Your Arrow with the saved answers and matches; the
// Contributor Dashboard button; phone width and the light theme; no console
// errors. Screenshots of every step at 390 and 1440 px to /tmp/registry-shots.
// npm run build && node e2e/registry.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const PORT = 4314;
const BASE = `http://localhost:${PORT}/#`;
const SHOTS = '/tmp/registry-shots';
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.unlinkSync(`${SHOTS}/${f}`);
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const b = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  fixedPrices(b); // the price hosts answer with fixed prices (e2e/price-mocks.cjs)
  const errors = [];
  const open = async (opts) => {
    const ctx = await b.newContext({ timezoneId: 'America/Chicago', colorScheme: 'dark', ...opts });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  // The page scrolls inside the frame's slot, so a full shot grows the window to fit it first.
  const shoot = async (p, name) => {
    await p.waitForTimeout(250);
    const vp = p.viewportSize();
    // On a phone the page itself scrolls, and the footer is fixed to the window's bottom.
    const extra = await p.evaluate(() => { const s = document.querySelector('.slot'); return Math.max(0, s ? s.scrollHeight - s.clientHeight : 0, document.documentElement.scrollHeight - innerHeight); });
    if (extra) await p.setViewportSize({ width: vp.width, height: vp.height + extra });
    await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
    if (extra) await p.setViewportSize(vp);
  };
  const step = (p) => p.locator('section[data-step]').getAttribute('data-step');
  const next = (p) => p.locator('[data-next]').click().then(() => p.waitForTimeout(250));
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const tabs = async (p) => (await p.locator('.steps button').allInnerTexts()).join(' ');
  const tab = (p, s) => p.locator(`[data-goto="${s}"]`).click().then(() => p.waitForSelector(`section[data-step="${s}"]`));
  // Joining: its parts, the main button (one beside the sentence, one in a phone's panel), the open choices.
  const parts = async (p) => (await p.locator('[data-part]').evaluateAll((x) => x.map((e) => e.lastChild.textContent.trim()))).join(' ');
  const lead = (p) => p.locator('[data-lead]').click().then(() => p.waitForTimeout(250));
  const menu = (p, id) => p.waitForSelector(`[data-menu="${id}"]`);
  // A skill, found by the search: can do, or want to learn.
  const skill = async (p, name, kind = 'can do') => {
    await p.locator('[data-skill-search]').fill(name);
    await p.getByRole('button', { name: `${name}: ${kind}`, exact: true }).click();
    await p.locator('[data-skill-search]').fill('');
  };

  // The whole wizard, as Maya. desk: validation and checks; phone: shots and fit.
  async function walk(p, w, desk) {
    const tag = `${w}`;
    await p.goto(`${BASE}/join?ref=x-longshot-teardown`);
    await p.waitForSelector('section[data-step="signin"]');
    await shoot(p, `${tag}-01-signin`);
    if (desk) {
      check(!(await p.getByRole('button', { name: /Discord/ }).count()) && (await p.locator('section[data-step="signin"]').innerText()).includes('Discord sign-in is coming soon'), 'sign in with GitHub or email; Discord is coming soon');
      check(!(await p.locator('.steps').count()) && !(await p.locator('.sidebar').isVisible()), 'the sign-in step has no progress bar, and the wizard no sidebar');
      check(!(await p.locator('[data-dashboard-button], .appsel, .search').count()) && (await p.locator('[data-leave]').innerText()) === 'Exit', 'joining, the top bar has no navigation, just a way out');
      const guide = await p.request.get(new URL(await p.locator('[data-agent-guide]').getAttribute('href'), p.url()).href);
      const text = await guide.text();
      check(guide.ok() && text.startsWith('# Joining Arrow'), 'the sign-in step links the guide for AI agents');
      // The guide lists every choice by name: it has to keep up with the app.
      const src = require('esbuild').buildSync({ stdin: { contents: "export { TAXONOMY, LANES } from './src/lib/registry';", resolveDir: `${__dirname}/..`, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', define: { 'import.meta.env': '{}' }, logLevel: 'silent' }).outputFiles[0].text;
      const mod = { exports: {} };
      new Function('module', 'exports', 'require', 'localStorage', src)(mod, mod.exports, require, { getItem: () => null, setItem() {}, removeItem() {} });
      const { TAXONOMY, LANES } = mod.exports;
      const missing = [...TAXONOMY.map(([g, , , tags]) => `- ${g}: ${tags.join(', ')}`), ...Object.values(LANES).map((l) => `- ${l}: `)].filter((l) => !text.includes(l) && !text.includes(l.replace(/: $/, '\n')));
      check(!missing.length, `the guide lists every interest and skill as the app does${missing.length ? `: ${missing.join(' | ')}` : ''}`);
    } else check(await fits(p), `${w}: sign-in fits the screen`);
    await p.getByRole('button', { name: 'Continue with GitHub' }).click();
    await p.waitForSelector('#js-first');
    check(true, `${w}: GitHub (demo) goes on to their name`);

    // Their name, colour and icon.
    if (desk) {
      check((await parts(p)) === 'You Contribute Interests Skills', 'joining has four parts');
      await p.locator('#js-first').fill('');
      await p.locator('[data-named]').click();
      check(await p.locator('#js-first').getAttribute('aria-invalid') === 'true' && await p.locator('.say').count() === 0, 'a name is required');
      check(await p.locator('[data-look-icon]').count() === 27 && await p.locator('[data-look-color]').count() === 10, 'ten colors and 27 icons to pick from');
    }
    await p.locator('#js-first').fill('Maya Okafor');
    if (desk) {
      await p.locator('[data-named]').click();
      check(await p.locator('.say').count() === 0 && await p.locator('.first .err').count() >= 1, 'and so are a color and an icon');
      await p.locator('#js-discord').fill('m'.repeat(41));
    }
    await p.locator('[data-look-color="teal"]').click();
    await p.locator('[data-look-icon="lotus"]').click();
    if (desk) {
      await p.locator('[data-named]').click();
      check(await p.locator('#js-discord').getAttribute('aria-invalid') === 'true' && await p.locator('.say').count() === 0, 'a Discord username is 40 characters at most');
    }
    await p.locator('#js-discord').fill('maya.builds');
    await shoot(p, `${tag}-02-name`);
    if (!desk) check(await fits(p), `${w}: the name fits`);
    await p.locator('[data-named]').click();
    await p.waitForSelector('.say');

    // The sentence: beside its choices at the desk, over them on a phone.
    if (!desk) await p.locator('[data-blank="lanes"]').click();
    await menu(p, 'lanes');
    if (desk) {
      await lead(p);
      check(await p.locator('[data-menu="lanes"] .err').count() === 1, 'at least one way to contribute is required');
    }
    await p.locator('[data-lane="hardware"]').click();
    await p.locator('[data-lane="engineer"]').click();
    const said = async () => (await p.locator('.say').innerText()).replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1');
    check((await said()).includes('contribute to building hardware and design and engineering'), `${w}: the sentence says what they ticked`);
    await shoot(p, `${tag}-03-contribute`);
    if (!desk) check(await fits(p), `${w}: contribute fits`);
    await lead(p);
    await menu(p, 'projects');
    if (desk) {
      const on = () => p.locator('[data-follow][aria-checked="true"]').count();
      const all = p.getByRole('button', { name: 'Follow everything' });
      await all.click();
      check(await on() === await p.locator('[data-follow]').count() && (await said()).includes('interested in all of it'), 'Follow everything picks every project');
      for (const x of await p.locator('[data-follow]').all()) await x.click();
      check(await on() === 0, 'each one clears again');
      await lead(p);
      check(await p.locator('[data-menu="projects"] .err').count() === 1, 'at least one project is required');
    }
    for (const id of ['quiver', 'longshot']) { const x = p.locator(`[data-follow="${id}"]`); if (await x.getAttribute('aria-checked') !== 'true') await x.click(); }
    check((await said()).includes('interested in Quiver and Longshot'), `${w}: and what they're interested in`);
    await shoot(p, `${tag}-04-interests`);
    if (!desk) check(await fits(p), `${w}: interests fit`);
    if (desk) {
      await p.waitForTimeout(150);
      await p.reload();
      await p.waitForSelector('.say');
      check((await p.locator('#js-name').inputValue()) === 'Maya Okafor' && (await said()).includes('contribute to building hardware and design and engineering') && (await said()).includes('Quiver and Longshot'), 'a reload in the middle keeps the answers');
      await p.locator('[data-leave]').click();
      await p.waitForSelector('[data-dashboard-button]');
      check(!p.url().includes('/join') && !(await p.locator('[data-leave]').count()), 'Save and exit leaves, and the whole top bar is back');
      await p.goto(`${BASE}/join`);
      await p.waitForSelector('.say');
      check((await said()).includes('Quiver and Longshot'), 'and Join picks up where they were');
      await p.locator('[data-blank="projects"]').click();
      if (!(await p.locator('[data-menu="projects"]').count())) await p.locator('[data-blank="projects"]').click();
      await menu(p, 'projects');
      await p.locator('[data-back]').click();
      await menu(p, 'lanes');
      check(true, 'Back goes to the choices before');
      check((await p.locator('[data-lead]').innerText()) === 'Next: skills', 'and Next goes on to the first part with no answer');
      await p.locator('[data-part="projects"]').click();
      await menu(p, 'projects');
    }
    await lead(p);
    await menu(p, 'skills');
    if (desk) {
      check(await p.locator('[data-skill]').count() === 43 && !(await p.getByRole('button', { name: /want to learn/ }).count()), 'all 43 skills, asking only what they can do');
      await lead(p);
      check(await p.locator('[data-menu="skills"] .err').count() === 1, 'at least one skill is required');
      await p.locator('[data-skill-search]').fill('zzz');
      check(!(await p.locator('[data-skill]').count()), 'a search with no match lists none');
      await p.locator('[data-skill-search]').fill('tokenom');
      check(await p.locator('[data-skill="Tokenomics"]').count() === 1 && await p.locator('[data-skill]').count() === 1, 'the search finds a skill');
      await p.locator('[data-skill-search]').fill('');
    }
    for (const t of ['Electrical', 'Power', 'Assembly']) await p.locator(`[data-skill="${t}"]`).click();
    check((await said()).includes('I can do Electrical, Power and Assembly'), `${w}: and what they can do`);
    await shoot(p, `${tag}-05-skills`);
    if (!desk) { check(await fits(p), `${w}: skills fit`); await lead(p); }

    // A bio, if they like.
    await p.locator('[data-blank="goal"]').click();
    await p.locator('#js-goal').fill('A Longshot pack for my own Quiver first, then packs for other people\'s');
    await shoot(p, `${tag}-06-bio`);
    if (!desk) { check(await fits(p), `${w}: the bio fits`); await lead(p); }
    check((await p.locator('.js').innerText()).includes('Anyone signed in to Arrow'), `${w}: who sees the profile is said beside the last button`);
    check((await p.locator('[data-next]').innerText()) === 'Join Arrow', `${w}: the last button is Join Arrow`);
    await p.locator('[data-next]').click();
    await p.waitForSelector('section[data-step="done"]');
    check((await p.locator('section[data-step="done"] h1').innerText()) === 'You\'re in, Maya', `${w}: done: "You're in, Maya"`);
    const mine = (await p.locator('[data-member-card]').innerText()).replace(/\s+/g, ' ');
    check(mine.includes('Maya Okafor') && mine.includes('building hardware') && mine.includes('Quiver and Longshot') && mine.includes('Electrical, Power and Assembly'), `${w}: with their member card`);
    if (desk) {
      check(await p.locator('[data-dashboard-button]').count() === 1, 'and the whole top bar is back');
      check((await p.locator('[data-done-projects] [data-project]').evaluateAll((x) => x.map((e) => e.dataset.project))).join() === 'quiver,longshot', 'and the projects they picked');
      check((await p.locator('[data-hello] textarea').inputValue()).startsWith('Hi all, I\'m Maya') && (await p.locator('[data-copy-open]').getAttribute('href')) === 'https://discord.com/invite/arrow', 'and a hello to copy and post on Discord');
    }
    await shoot(p, `${tag}-07-done`);
    if (!desk) check(await fits(p), `${w}: done fits`);

    // The optional sections wait on the dashboard: tabs of the finished profile, saved together.
    await p.locator('[data-dashboard]').click();
    await p.waitForSelector('[data-extras]');
    if (desk) check(await p.locator('[data-extra]').count() === 5, 'the dashboard offers five optional sections');
    await p.locator('[data-extra="story"]').click();
    await p.waitForSelector('section[data-step="story"]');
    check((await tabs(p)) === 'Interests Projects Bio Skills Story Place Time Links Privacy', `${w}: an optional section opens the profile to edit`);
    await p.getByLabel('Something you\'ve built, and what went wrong').fill('I built a 48 V, 14S5P e-bike pack from salvaged laptop cells. A sense lead chafed through on the frame and took the BMS with it.');
    if (desk) {
      await p.waitForTimeout(150);
      await p.reload();
      await p.waitForSelector('section[data-step="story"]');
      check((await p.getByLabel('Something you\'ve built, and what went wrong').inputValue()).includes('sense lead chafed'), 'a reload while editing keeps the unsaved answer');
    }
    await shoot(p, `${tag}-06-story`);
    // Editing, the skills have Want to learn too, and the full list is open.
    await tab(p, 'skills');
    await skill(p, 'Firmware', 'want to learn');
    if (desk) {
      check(await p.locator('[data-skill-group]').count() === 9 && !(await p.locator('[data-browse-skills]').count()), 'editing, the full list is open');
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 1 to learn', 'counts what they can do and want to learn');
      await skill(p, 'Mechanical');
      await skill(p, 'Mechanical', 'want to learn');
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 2 to learn', 'a skill is one or the other');
      await skill(p, 'Mechanical', 'want to learn');
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 1 to learn', 'and again clears it');
    }
    await tab(p, 'place');
    await p.locator('#city').fill('Houston');
    await p.locator('#country').fill('United States');
    for (const t of ['solder', 'spot', 'scope', 'fdm']) await p.locator(`[data-tool="${t}"]`).click();
    await p.getByRole('button', { name: 'Build my own Quiver or pack' }).click();
    await p.getByRole('button', { name: 'Help at a build day' }).click();
    await p.getByRole('radio', { name: 'Up to 300 km' }).click();
    await shoot(p, `${tag}-07-place`);
    if (!desk) check(await fits(p), `${w}: place fits`);
    await tab(p, 'time');
    if (desk) check((await p.locator('#tz').inputValue()) === 'America/Chicago', 'the time zone defaults to the browser\'s');
    await p.getByRole('radio', { name: '5 to 10 h a week' }).click();
    await p.getByRole('button', { name: 'Weekday evenings' }).click();
    await p.getByRole('button', { name: 'Learning', exact: true }).click();
    await p.getByRole('button', { name: 'Build my own', exact: true }).click();
    await shoot(p, `${tag}-08-time`);
    await tab(p, 'links');
    if (desk) check((await p.getByRole('radio', { name: 'X', exact: true }).getAttribute('aria-checked')) === 'true' && (await p.locator('section[data-step="links"]').innerText()).includes('Filled in from your link (x-longshot-teardown)'), 'how they heard is filled in from the ref');
    if (desk) check((await p.locator('#discord').inputValue()) === 'maya.builds', 'the Discord username they joined with is here');
    await p.locator('#discord').fill('maya.builds');
    await p.locator('#x').fill('@mayabuilds');
    if (desk) {
      await p.locator('#work0').fill('my e-bike pack video');
      await next(p);
      check(await step(p) === 'links' && (await p.locator('section[data-step="links"] .err').first().innerText()).includes('doesn\'t look like a link'), 'a link that isn\'t one is stopped, with the message under it');
    }
    await p.locator('#work0').fill('printables.com/@mokafor');
    await shoot(p, `${tag}-09-links`);
    await tab(p, 'visibility');
    if (desk) {
      await p.locator('#blurb').fill('Pack builder, see mokafor.dev for my work');
      await next(p);
      check((await p.locator('section[data-step="visibility"] .err').first().innerText()).includes('Keep links out of the blurb'), 'the blurb takes no links');
      await p.locator('#blurb').fill('x'.repeat(141));
      check((await p.locator('[data-blurb-count]').innerText()) === '-1', 'the blurb counts down to 140');
      await next(p);
      check((await p.locator('section[data-step="visibility"] .err').first().innerText()).includes('140 at most'), 'the blurb is 140 characters at most');
      await p.locator('[data-mapd="Firmware"]').click();
      check((await p.locator('[aria-labelledby="md-l"] + .err').innerText()).includes('3 at most') && (await p.locator('[data-mapd="Firmware"]').getAttribute('aria-pressed')) === 'false', 'the card takes up to 3 disciplines');
    }
    await p.locator('#blurb').fill('Utility field tech in Houston. Built a 14S e-bike pack from salvaged cells. Here to build Longshot packs.');
    if (desk) {
      check((await p.locator('[data-toggle="map"]').getAttribute('aria-checked')) === 'false', 'the map starts off; they turn it on');
      const who = await p.locator('[data-who-sees]').innerText();
      check(who.includes('Anyone signed in to Arrow') && who.includes('not where you are') && !/members see/i.test(who), 'off the map: anyone signed in sees the profile, not where they are');
    }
    await p.locator('[data-toggle="map"]').click();
    if (desk) check((await p.locator('[data-who-sees]').innerText()).includes('your city and local time, as on the map'), 'on the map at city precision: signed-in people see the city, as on the map');
    await p.locator('[data-toggle="call"]').click();
    await p.getByRole('button', { name: 'Weekday evenings' }).click();
    const preview = await p.locator('[data-card-preview]').innerText();
    if (desk) check(preview.includes('Maya Okafor') && preview.includes('Houston, United States') && preview.includes('Electrical') && !preview.includes('maya.builds') && preview.includes('Utility field tech'), 'the public card previews live, without the Discord handle they typed (no sign-in proved it)');
    await shoot(p, `${tag}-10-visibility`);
    if (!desk) check(await fits(p), `${w}: who sees what fits`);
    check((await p.locator('[data-next]').innerText()) === 'Save profile', `${w}: every section has Save profile`);
    await p.locator('[data-next]').click();
    await p.waitForSelector('[data-wtb]');
    await p.waitForTimeout(300);
    await shoot(p, `${tag}-11-you`);
    if (!desk) check(await fits(p), `${w}: Your Arrow fits`);
  }

  // Desk -----------------------------------------------------------------------------------
  const p = await open({ viewport: { width: 1440, height: 900 } });
  await walk(p, 1440, true);
  const you = await p.locator('main').innerText();
  check(/^Good (morning|afternoon|evening), Maya$/.test(await p.locator('h1.title').innerText()), 'Your Arrow greets them by first name and time of day');
  check(you.includes('Your bio: A Longshot pack for my own Quiver first'), 'what they want to build is the line under it');
  const hello = await p.locator('#hello').inputValue();
  check(hello.startsWith('Hi all, I\'m Maya from Houston.') && hello.includes('What I\'d like to work on: a Longshot pack') && hello.includes('Electrical, Power and Assembly'), 'a hello for #introductions drafted from their answers');
  check((await p.getByRole('link', { name: /Open Arrow's Discord/ }).getAttribute('href')) === 'https://discord.com/invite/arrow', 'a link to Arrow\'s Discord');
  check(!(await p.locator('[data-check="call"]').count()), 'no welcome call item while WELCOME_CALL is unset');
  const matches = await p.locator('[data-match]').evaluateAll((els) => els.map((e) => e.getAttribute('data-match') + ' | ' + e.innerText.replace(/\s+/g, ' ')));
  check(matches.length >= 3, `Matched for you lists work (${matches.length})`);
  check(matches.some((m) => m.startsWith('guide:') && /spot welder|Electrical|Power|Assembly/.test(m)), 'a manufacturing-guide step with open questions, matched by what they can do or their tools');
  check(matches.some((m) => m.startsWith('thread:')), 'an open thread in a zone that fits');
  check(matches.every((m) => m.includes('because:')), 'every match says why');
  const card = await p.locator('aside .pcard').innerText();
  check(card.includes('Maya Okafor') && card.includes('Houston, United States') && card.includes('Utility field tech') && !card.includes('maya.builds'), 'their public card, without the typed Discord handle');
  check((await p.locator('[data-card-why]').innerText()).includes('Anyone signed in to Arrow also sees') && (await p.locator('[data-card-why]').innerText()).includes('your city as on the map'), 'their card says what anyone signed in sees, place as on the map');
  const rec = await p.locator('[data-record]').innerText();
  check(rec.includes('Joined, heard about Arrow on X (link: x-longshot-teardown)') && rec.includes('Profile done'), 'their record: joined, how they came, profile done');
  await p.locator('[data-match^="guide:"]').first().click();
  await p.waitForTimeout(500);
  check(p.url().includes('/longshot/build/guide?step='), 'a guide match opens the guide at its step');
  await p.goBack();
  await p.waitForSelector('[data-match^="thread:"]');
  await p.locator('[data-match^="thread:"]').first().click();
  await p.waitForSelector('aside.panel h1.title');
  check(p.url().includes('thread='), 'a thread match opens the thread in the panel');
  // Their comment shows on their record.
  await p.locator('aside.panel').getByRole('textbox', { name: 'New comment' }).fill('I can weld these on my capacitor welder and report back.');
  await p.locator('aside.panel').getByRole('button', { name: 'Comment', exact: true }).click();
  await p.waitForTimeout(300);
  await p.getByRole('link', { name: 'Contributor Dashboard' }).click();
  await p.waitForSelector('[data-record]');
  check(p.url().endsWith('#/you'), 'the Contributor Dashboard button opens Your Arrow');
  const rec2 = await p.locator('[data-record]').innerText();
  check(rec2.includes('Commented on') || rec2.includes('Started a thread'), 'what they wrote in the app shows on their record');
  check(await p.locator('[data-check="real"]').evaluate((e) => e.classList.contains('done')), 'and ticks "Do one real thing"');
  await p.locator('[data-copy]').click();
  await p.waitForTimeout(100);
  check((await p.locator('[data-copy]').innerText()) === 'Copied', 'Copy copies the hello');
  await p.getByRole('checkbox', { name: 'I posted my hello' }).click();
  check((await p.locator('h2#gs-h .n').innerText()) === '3 of 3', 'ticking the hello completes the list');

  // Their own edit of the hello stays; an untouched one follows the profile.
  const edit = async () => { await p.getByRole('link', { name: 'Edit profile' }).click(); await p.waitForSelector('section[data-step="interests"]'); };
  const saveEdit = async () => { await p.locator('[data-next]').click(); await p.waitForSelector('[data-wtb]'); };
  await p.getByRole('checkbox', { name: 'I posted my hello' }).click();
  await edit();
  await tab(p, 'visibility');
  await p.locator('[data-toggle="map"]').click();
  await saveEdit();
  check((await p.locator('#hello').inputValue()).startsWith('Hi all, I\'m Maya. '), 'off the map, the hello leaves out where they are');
  await p.locator('#hello').fill('My own hello.');
  await edit();
  await tab(p, 'visibility');
  await p.locator('[data-toggle="map"]').click();
  await saveEdit();
  check((await p.locator('#hello').inputValue()) === 'My own hello.', 'a hello they edited is left alone');

  // Edit: every section a tab, prefilled; one Save for all of them.
  await edit();
  check((await p.locator('[data-lane="hardware"]').getAttribute('aria-checked')) === 'true', 'a finished profile opens /join prefilled to edit');
  check(!(await p.locator('[data-goto="signin"]').count()), 'editing has no sign-in step');
  await tab(p, 'goal');
  check((await p.locator('#wtb').inputValue()).startsWith('A Longshot pack') && (await p.locator('#name').inputValue()) === 'Maya Okafor', 'the goal and name come back');
  await p.locator('#wtb').fill('Never saved');
  await p.locator('[data-cancel]').click();
  await p.waitForSelector('[data-discard-ask]');
  await p.locator('[data-keep]').click();
  check((await p.locator('#wtb').inputValue()) === 'Never saved', 'Cancel asks before it loses a change; Keep editing keeps it');
  await p.locator('[data-cancel]').click();
  await p.locator('[data-discard]').click();
  await p.waitForSelector('[data-wtb]');
  check(!(await p.locator('[data-wtb]').innerText()).includes('Never saved'), 'Discard leaves the profile as it was');
  await edit();
  await tab(p, 'time');
  await p.locator('[data-cancel]').click();
  await p.waitForSelector('[data-wtb]');
  check(true, 'with nothing changed, Cancel just leaves');
  await edit();
  await tab(p, 'goal');
  await p.locator('#wtb').fill('');
  await tab(p, 'links');
  await next(p);
  check(await step(p) === 'goal' && (await p.locator('#wtb-err').count()) === 1, 'saving goes to the section with a problem');
  await p.locator('#wtb').fill('A Longshot pack for my own Quiver, then a build day in Houston');
  await tab(p, 'visibility');
  check((await p.locator('[data-toggle="call"]').getAttribute('aria-checked')) === 'true' && (await p.getByRole('button', { name: 'Weekday evenings' }).getAttribute('aria-pressed')) === 'true', 'the intro-call choice and its times come back too');
  await p.locator('[data-next]').click();
  await p.waitForSelector('[data-wtb]');
  check((await p.locator('[data-wtb]').innerText()).includes('then a build day in Houston'), 'Save profile goes to Your Arrow with the change');
  await p.goto(`${BASE}/join?step=links`);
  await p.waitForSelector('section[data-step="links"]');
  check((await p.locator('#x').inputValue()) === 'mayabuilds' && (await p.locator('#work0').inputValue()) === 'https://printables.com/@mokafor', 'links come back as handles and addresses');

  // Light theme at the desk.
  await p.evaluate(() => { localStorage.setItem('arrow.theme', 'light'); });
  await p.goto(`${BASE}/join?step=visibility`);
  await p.reload();
  await p.waitForSelector('section[data-step="visibility"]');
  await shoot(p, '1440-light-10-visibility');
  await p.goto(`${BASE}/join?step=skills`);
  await p.waitForSelector('section[data-step="skills"]');
  await shoot(p, '1440-light-04-skills');
  await p.goto(`${BASE}/you`);
  await p.waitForSelector('[data-wtb]');
  await p.waitForTimeout(300);
  await shoot(p, '1440-light-11-you');

  // Just following along: no work questions.
  const f = await open({ viewport: { width: 1440, height: 900 } });
  await f.goto(`${BASE}/you`);
  await f.waitForSelector('.start');
  check((await f.locator('.start').innerText()).includes('Fill in your profile'), 'Your Arrow without a profile asks for one');
  await f.getByRole('link', { name: 'Fill in your profile' }).click();
  await f.waitForSelector('section[data-step="signin"]');
  await f.getByRole('button', { name: 'Continue with email' }).click();
  await f.locator('#js-first').fill('Sam Watcher');
  await f.locator('[data-look-color="gold"]').click();
  await f.locator('[data-look-icon="sailboat"]').click();
  await f.locator('[data-named]').click();
  await menu(f, 'lanes');
  await f.locator('[data-lane="engineer"]').click();
  await f.locator('[data-lane="follow"]').click();
  check((await f.locator('[data-lane="engineer"]').getAttribute('aria-checked')) === 'false', '"Just following along" stands on its own');
  check((await parts(f)) === 'You Contribute Interests' && !(await f.locator('[data-blank="skills"]').count()), 'following: no skills asked');
  await lead(f);
  await menu(f, 'projects');
  for (const x of await f.locator('[data-follow]').all()) if ((await x.getAttribute('aria-checked') === 'true') !== (await x.getAttribute('data-follow') === 'quiver')) await x.click();
  await f.locator('[data-next]').click();
  await f.waitForSelector('section[data-step="done"]');
  const savedTz = () => f.evaluate(() => JSON.parse(localStorage.getItem('superapp:registry.v3')).people.find((x) => x.display_name === 'Sam Watcher')?.tz);
  await f.locator('[data-dashboard]').click();
  await f.locator('[data-extra="links"]').click();
  await f.waitForSelector('section[data-step="links"]');
  await next(f);
  await f.waitForSelector('[data-wtb]');
  check(!(await savedTz()), 'their time zone isn\'t saved before they\'ve seen it');
  check((await f.locator('#hello').inputValue()).includes('I\'d like to keep up with Quiver.'), 'a goal that\'s a sentence stands alone in the hello');
  await f.goto(`${BASE}/join?step=visibility`);
  await f.waitForSelector('section[data-step="visibility"]');
  await f.locator('[data-toggle="map"]').click();
  await next(f);
  check((await f.locator('#vcountry').getAttribute('aria-invalid')) === 'true', 'turned on, the map needs a country');
  await f.locator('[data-toggle="map"]').click();
  await next(f);
  await f.goto(`${BASE}/you`);
  await f.waitForSelector('[data-wtb]');
  check((await f.locator('main').innerText()).includes('You\'re following along') && !(await f.locator('[data-match]').count()), 'Your Arrow shows a follower where things happen, no matched work');
  check((await f.locator('aside .why').first().innerText()).includes('Not on the map'), 'their card says they\'re off the map');
  // Delete my profile: a confirm that says what goes and what stays, then a fresh start.
  check(!(await f.locator('[data-confirm-delete]').count()), 'Delete my profile asks first');
  await f.locator('[data-delete-profile]').click();
  const conf = await f.locator('[data-confirm-delete]').innerText();
  check(conf.includes('What goes') && conf.includes('your card on the map') && conf.includes('What stays: your Arrow account'), 'the confirm says what goes and what stays');
  await f.locator('[data-confirm-delete] [data-confirm]').click();
  await f.waitForSelector('[data-profile-deleted]');
  check((await f.locator('main').innerText()).includes('Fill in your profile') && !(await f.locator('[data-delete-mine]').count()), 'deleted: the profile is gone, the account isn\'t, and they can start again');
  await f.goto(`${BASE}/community/people`);
  await f.waitForSelector('text=Maya Okafor');
  check(!(await f.locator('main').innerText()).includes('Sam Watcher') && (await f.locator('[data-sample-label]').innerText()) === 'Sample people, not real', 'deleted: they\'re not in the People list; the demo says its people are samples');

  // Phone: the same walk, a shot of every step.
  const ph = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await walk(ph, 390, false);
  await ph.evaluate(() => { localStorage.setItem('arrow.theme', 'light'); });
  await ph.reload();
  await ph.waitForSelector('[data-wtb]');
  await ph.waitForTimeout(300);
  await shoot(ph, '390-light-11-you');
  check(await fits(ph), '390 light: Your Arrow fits');

  check(!errors.length, `no console or page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await b.close();
  srv.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
