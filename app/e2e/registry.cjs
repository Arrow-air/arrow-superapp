// Walks the registry's newcomer side against a built demo dist (no Supabase
// env): the join wizard's four questions from a ref link to done, with their
// validation and a reload in the middle, the optional sections after it, "just
// following" skipping the skills, editing a finished profile; Your Arrow with the saved answers and matches; the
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
    } else check(await fits(p), `${w}: sign-in fits the screen`);
    await p.getByRole('button', { name: 'Continue with GitHub' }).click();
    await p.waitForSelector('section[data-step="interests"]');
    check(p.url().includes('step=interests'), `${w}: GitHub (demo) goes on to "What brings you to Arrow?"`);
    if (desk) {
      check((await tabs(p)) === 'Interests Projects Goal Skills', 'joining is four questions');
      await next(p);
      check(await step(p) === 'interests' && (await p.locator('.err').innerText()).includes('Pick at least one'), 'an interest is required');
    }
    await p.locator('[data-lane="hardware"]').click();
    await p.locator('[data-lane="engineer"]').click();
    check((await p.locator('.wiznav').innerText()).includes('2 selected'), `${w}: counts the interests`);
    await shoot(p, `${tag}-02-interests`);
    if (!desk) check(await fits(p), `${w}: interests fit`);
    await next(p);

    check(await step(p) === 'projects', `${w}: on to projects`);
    if (desk) {
      const on = () => p.locator('[data-follow][aria-checked="true"]').count();
      await p.locator('[data-follow-all]').click();
      check(await on() === await p.locator('[data-follow]').count(), 'Follow everything picks every project');
      await p.locator('[data-follow-all]').click();
      check(await on() === 0, 'and then clears them');
      await p.locator('[data-follow="quiver"]').click();
    }
    await shoot(p, `${tag}-02b-projects`);
    if (!desk) check(await fits(p), `${w}: projects fit`);
    await next(p);

    check(await step(p) === 'goal', `${w}: on to the goal`);
    if (desk) {
      await p.locator('#name').fill('');
      await next(p);
      check(await step(p) === 'goal' && (await p.locator('#wtb-err').count()) === 1 && (await p.locator('#name').getAttribute('aria-invalid')) === 'true', 'a goal and a name are required, each with its message');
      const goal = () => p.locator('#wtb').inputValue();
      await p.locator('[data-idea="projects"]').click();
      check((await goal()) === 'I\'d like to learn more about Quiver.' && !(await p.locator('#wtb-err').count()), 'a starting point fills the goal and clears the error');
      await tab(p, 'projects');
      await p.locator('[data-follow="longshot"]').click();
      await next(p);
      check((await goal()) === 'I\'d like to learn more about Quiver and Longshot.', 'an untouched starting point follows a changed answer');
      await p.locator('[data-idea="hardware"]').click();
      check((await goal()) === 'I\'d like to make or assemble parts near me.', 'another starting point replaces it');
      await p.locator('#wtb').fill('My own words.');
      await p.locator('[data-idea="engineer"]').click();
      check((await goal()) === 'My own words. I\'d like to design aircraft parts in CAD.', 'but their own words stay');
    }
    await p.locator('#wtb').fill('A Longshot pack for my own Quiver first, then packs for other people\'s');
    await p.locator('#name').fill('Maya Okafor');
    if (desk) {
      await p.waitForTimeout(150);
      await p.reload();
      await p.waitForSelector('section[data-step="goal"]');
      check((await p.locator('#wtb').inputValue()).startsWith('A Longshot pack'), 'a reload in the middle comes back to the same step with the answer');
      await p.goto(`${BASE}/quiver/overview/summary`);
      await p.goto(`${BASE}/join`);
      await p.waitForSelector('section[data-step="goal"]');
      check(true, 'leaving and opening /join again resumes where they stopped');
      await p.goBack();
      await p.goForward();
      await p.waitForSelector('section[data-step="goal"]');
    }
    await shoot(p, `${tag}-03-goal`);
    if (!desk) check(await fits(p), `${w}: goal fits`);
    await next(p);

    check(await step(p) === 'skills', `${w}: on to skills`);
    if (desk) {
      const sug = p.locator('[data-skill-rows="suggested"] li');
      check(await sug.count() === 8 && await p.locator('[data-skill="Machining"]').count() === 1 && await p.locator('[data-skill="CAD"]').count() === 1, 'suggests 8 skills, some for each interest');
      check(await p.locator('[data-skill-group]').count() === 9, 'and lists all nine groups');
      await p.locator('[data-skill-search]').fill('zzz');
      check((await p.locator('.skills').innerText()).includes('matches “zzz”'), 'a search with no match says so');
      await p.locator('[data-skill-search]').fill('');
    }
    for (const t of ['Electrical', 'Power', 'Assembly']) await skill(p, t);
    await skill(p, 'Firmware', 'want to learn');
    if (desk) {
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 1 to learn', 'counts what they can do and want to learn');
      await skill(p, 'Mechanical');
      await skill(p, 'Mechanical', 'want to learn');
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 2 to learn', 'a skill is one or the other');
      await skill(p, 'Mechanical', 'want to learn');
      check((await p.locator('[data-counts]').innerText()) === '3 can do · 1 to learn', 'the same one again clears it');
      check((await p.locator('[data-who-sees-short]').innerText()).includes('Anyone signed in to Arrow'), 'who sees the profile is said beside Finish');
    }
    await shoot(p, `${tag}-04-skills`);
    if (!desk) check(await fits(p), `${w}: skills fit`);
    check((await p.locator('[data-next]').innerText()) === 'Finish', `${w}: the fourth question finishes`);
    await p.locator('[data-next]').click();
    await p.waitForSelector('section[data-step="done"]');
    check((await p.locator('section[data-step="done"] h1').innerText()) === 'You\'re in, Maya', `${w}: done: "You're in, Maya"`);
    await p.waitForTimeout(300);
    if (desk) {
      check((await p.locator('.next3 .it').count()) === 3, 'done shows three next steps');
      check((await p.locator('[data-extra]').count()) === 5, 'and five optional sections');
    }
    await shoot(p, `${tag}-05-done`);
    if (!desk) check(await fits(p), `${w}: done fits`);

    // The optional sections: tabs of the finished profile, saved together.
    await p.locator('[data-extra="story"]').click();
    await p.waitForSelector('section[data-step="story"]');
    check((await tabs(p)) === 'Interests Projects Goal Skills Story Place Time Links Privacy', `${w}: an optional section opens the profile to edit`);
    await p.getByLabel('Something you\'ve built, and what went wrong').fill('I built a 48 V, 14S5P e-bike pack from salvaged laptop cells. A sense lead chafed through on the frame and took the BMS with it.');
    if (desk) {
      await p.waitForTimeout(150);
      await p.reload();
      await p.waitForSelector('section[data-step="story"]');
      check((await p.getByLabel('Something you\'ve built, and what went wrong').inputValue()).includes('sense lead chafed'), 'a reload while editing keeps the unsaved answer');
    }
    await shoot(p, `${tag}-06-story`);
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
  check(you.includes('Your goal: A Longshot pack for my own Quiver first'), 'what they want to build is the line under it');
  const hello = await p.locator('#hello').inputValue();
  check(hello.startsWith('Hi all, I\'m Maya from Houston.') && hello.includes('What I\'d like to work on: a Longshot pack') && hello.includes('electrical, power and assembly'), 'a hello for #introductions drafted from their answers');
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
  await p.waitForSelector('[data-wtb]');
  check(!(await p.locator('[data-wtb]').innerText()).includes('Never saved'), 'Cancel leaves the profile as it was');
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
  await f.waitForSelector('section[data-step="interests"]');
  await f.locator('[data-lane="engineer"]').click();
  await f.locator('[data-lane="follow"]').click();
  check((await f.locator('[data-lane="engineer"]').getAttribute('aria-checked')) === 'false', '"Just following along" stands on its own');
  check((await tabs(f)) === 'Interests Projects Goal', 'following: three questions, no skills');
  await next(f);
  await next(f);
  check(await step(f) === 'goal' && (await f.locator('[data-next]').innerText()) === 'Finish', 'the goal is their last question');
  await f.locator('[data-idea="projects"]').click();
  check((await f.locator('#wtb').inputValue()) === 'I\'d like to keep up with Quiver.', 'with a starting point for someone following');
  await f.locator('#name').fill('Sam Watcher');
  await f.goto(`${BASE}/join?step=skills`);
  await f.waitForSelector('section[data-step]');
  check(await step(f) === 'goal', 'a follower can\'t be sent to the skills');
  await next(f);
  await f.waitForSelector('section[data-step="done"]');
  const savedTz = () => f.evaluate(() => JSON.parse(localStorage.getItem('superapp:registry.v3')).people.find((x) => x.display_name === 'Sam Watcher')?.tz);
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
