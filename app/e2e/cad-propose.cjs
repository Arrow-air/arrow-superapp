// Propose this change: the CLA before submitting, credit by name, and the GitHub steps one at a time.
// Production build, real DOM, stubbed CAD API (no GitHub, Arrow or CLA requests leave the browser).
const { chromium } = require('playwright-core');
const { createServer } = require('node:http');
const assert = require('node:assert/strict');
const pin = require('../src/modules/cad/cla/cla.json');

const project = 'caribou',
  name = 'frame',
  repo = 'Arrow-air/project-caribou',
  base_sha = 'b'.repeat(40);
const before = JSON.stringify({ format: 'solidcraft/92', features: [{ type: 'box', id: 1, name: 'Plate' }], params: [] });
const after = JSON.stringify({ ...JSON.parse(before), params: [{ name: 'Width', expr: '44 mm' }] });
const member = { name: 'Ada Lovelace', anonymous: 'Arrow member 0123456789abcdef' };

// What publish-options says for the GitHub path, from where each step stands.
function githubPath(g) {
  const state = g.cla !== 'signed' ? 'cla' : g.fork === 'missing' ? 'create' : g.app !== 'ok' ? 'install' : 'ready';
  return {
    state,
    cla: g.cla,
    fork: g.fork,
    app: g.fork === 'ok' ? g.app : 'unknown',
    repo: 'dev/project-caribou',
    install:
      'https://github.com/apps/arrow-shared-cad/installations/new/permissions?suggested_target_id=23&repository_ids%5B%5D=42',
  };
}

async function open(browser, site, { login, options, published, width = 1440 }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  const seen = { options: 0, accepted: [], checks: [], writes: [], prompts: [], issues: [] };
  p.on('pageerror', (e) => seen.issues.push(e.message));
  p.on('dialog', (d) => {
    seen.prompts.push(d.message());
    return d.accept();
  });
  // GitHub and arrowair.com open in new tabs: those requests are refused here, so close the tabs.
  ctx.on('page', (tab) => {
    if (tab !== p) void tab.close();
  });
  await ctx.route('**/*', async (r) => {
    const q = r.request(),
      url = new URL(q.url());
    if (url.origin !== site) return r.abort();
    if (!url.pathname.startsWith('/api/cad/github/')) return r.continue();
    const data = q.postDataJSON();
    switch (url.pathname.split('/').pop()) {
      case 'session':
        return r.fulfill({ json: { configured: true, dual: true, login } });
      case 'list':
        return r.fulfill({ json: { repo, base_sha, pulls: [], designs: [{ name, path: 'pt1.5/cad/solidcraft/frame.json' }] } });
      case 'read':
        return r.fulfill({
          json: {
            sha: base_sha,
            document: JSON.stringify({
              format: 'solidcraft/92',
              params: [],
              features: [
                { type: 'import', step_blob: 'blobs/0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00.step' },
              ],
            }),
          },
        });
      case 'publish-options':
        seen.options++;
        return r.fulfill({
          json: { pilot: false, checkRequired: true, repo: 'Arrow-air/cad-submissions-caribou', login, ...options() },
        });
      case 'accept-cla':
        seen.accepted.push(data);
        return r.fulfill({ json: { accepted: true, accepted_at: new Date().toISOString() } });
      case 'check':
        seen.checks.push(data);
        return r.fulfill({
          json: {
            version: '0.66.0',
            features: 2,
            bodies: 63,
            warnings: 0,
            until: Date.now() + 900000,
            volume_mm3: 1,
            sha256: '0'.repeat(64),
          },
        });
      case 'publish':
        seen.writes.push(data);
        return r.fulfill({
          json: {
            number: 101,
            title: 'Test',
            url: 'https://github.com/' + repo + '/pull/101',
            head_sha: 'a'.repeat(40),
            review_url: 'https://app.arrowair.com/#/caribou/overview/cad?pr=101',
            labels: ['cad'],
            ...published,
          },
        });
      default:
        seen.issues.push(url.pathname);
        return r.abort();
    }
  });
  await p.goto(site + '/#/caribou/overview/cad', { waitUntil: 'domcontentloaded' });
  await p.locator('.design').waitFor();
  await p.evaluate(
    (d) =>
      new Promise((ok, fail) => {
        const req = indexedDB.open('arrow-cad-github', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('drafts', 'readwrite');
          tx.objectStore('drafts').put(d, d.project);
          tx.oncomplete = () => {
            req.result.close();
            ok();
          };
          tx.onabort = fail;
        };
        req.onerror = fail;
      }),
    {
      version: 1,
      project,
      name,
      repo,
      base_sha,
      document: after,
      before,
      title: 'Widen the plate',
      body: 'Checked in SolidCraft.',
      summary: false,
      saved_at: Date.now(),
    },
  );
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.getByRole('heading', { name: 'Propose this change' }).waitFor();
  return { ctx, p, seen };
}
const button = (p, label) => p.getByRole('button', { name: label, exact: true });

async function run() {
  const { production } = await import('../scripts/cad/production.mjs');
  const browser = await chromium.launch({ channel: 'chrome' });
  const server = createServer(production({})).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const site = 'http://127.0.0.1:' + server.address().port;
  try {
    // Submit through Arrow: accept the CLA in the app, then choose the credit.
    {
      let accepted = false;
      const { ctx, p, seen } = await open(browser, site, {
        login: null,
        published: { mode: 'managed', first_pr: false },
        options: () => ({ managed: accepted ? 'ready' : 'cla', credit: member, personal: { state: 'connect', cla: null } }),
      });
      assert(await p.getByLabel('Submit through Arrow', { exact: true }).isChecked(), 'Arrow is the default path');
      await p.getByRole('heading', { name: 'Accept Arrow’s contributor agreement' }).waitFor();
      const text = p.getByRole('region', { name: 'Arrow Air Contributor License Agreement' });
      assert.match(
        await text.innerText(),
        /Arrow Air Contributor License Agreement[\s\S]*Section 2\.ii[\s\S]*Print Entity Name and Title/,
      );
      assert(await text.evaluate((el) => el.scrollHeight > el.clientHeight + 100), 'the full text scrolls inside its box');
      const accept = button(p, 'Accept and continue');
      assert(await accept.isDisabled());
      await p.getByLabel('Full name').fill('  Ada Lovelace ');
      assert(await accept.isDisabled(), '"I agree" is required');
      await p.getByLabel('I agree').check();
      assert.match(await p.locator('.cla').innerText(), new RegExp('Date: [^\\n]*' + new Date().getFullYear()));
      accepted = true;
      await accept.click();
      await p.getByText('Credit on GitHub').waitFor();
      assert.deepEqual(seen.accepted, [{ project, sha256: pin.sha256, agree: true, full_name: 'Ada Lovelace', entity: '' }]);
      // The exact credit line, before anything is checked or confirmed.
      const line = p.locator('.line');
      assert.equal(await line.innerText(), 'The pull request will say: Proposed by Ada Lovelace via Arrow Shared CAD.');
      await p.getByLabel('Stay anonymous (Arrow member 0123456789abcdef)').check();
      assert.match(await line.innerText(), /Proposed by Arrow member 0123456789abcdef via Arrow Shared CAD\./);
      await p.getByLabel('Ada Lovelace', { exact: true }).check();
      await button(p, 'Check geometry').click();
      await button(p, 'Open public PR').click();
      await p.getByText('Pull request opened', { exact: true }).waitFor();
      assert.equal(seen.prompts.length, 1);
      assert.match(seen.prompts[0], /The PR will say: Proposed by Ada Lovelace via Arrow Shared CAD\./);
      assert.equal(seen.writes[0].confirm.credit, 'Ada Lovelace');
      assert.equal(seen.writes[0].mode, 'managed');
      assert.equal(seen.checks[0].confirm.credit, 'Ada Lovelace');
      await p.getByRole('link', { name: 'Review #101 in 3D' }).waitFor();
      assert.equal(await p.getByText(/A maintainer starts the checks/).count(), 0);
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS Arrow path: CLA accepted in the app, credit by name or anonymous, exact credit line before confirming');
    }

    // Use my GitHub account: each step completes when GitHub reports it.
    {
      const g = { cla: 'unsigned', fork: 'missing', app: 'unknown' };
      const { ctx, p, seen } = await open(browser, site, {
        login: 'dev',
        published: { mode: 'personal', first_pr: true },
        options: () => ({ managed: 'sign-in', credit: null, personal: githubPath(g) }),
      });
      assert(
        await p.getByLabel('Use my GitHub account', { exact: true }).isChecked(),
        'GitHub is the default when only GitHub is connected',
      );
      const steps = p.getByRole('list', { name: 'Set up your GitHub account' });
      assert.match(await steps.locator('li').first().innerText(), /✓\s*Connect GitHub/);
      await p.getByText('Arrow takes changes only from people who have signed its CLA, and @dev hasn’t yet.').waitFor();
      const sign = p.getByRole('link', { name: 'Sign the CLA ↗' });
      assert.equal(await sign.getAttribute('href'), 'https://www.arrowair.com/docs/contributing/cla');
      assert.equal(await sign.getAttribute('target'), '_blank');
      assert.equal(await steps.getByRole('link').count(), 1, 'one step at a time');
      assert.equal(await button(p, 'Check geometry').count(), 0);
      await sign.click();
      await p.getByText(/Waiting for GitHub/).waitFor();
      g.cla = 'signed';
      await button(p, 'I’m done').click();
      const fork = p.getByRole('link', { name: 'Create your fork ↗' });
      await fork.waitFor();
      assert.equal(await fork.getAttribute('href'), 'https://github.com/Arrow-air/project-caribou/fork');
      assert.match(await steps.locator('li').nth(1).innerText(), /✓/);
      await fork.click();
      // GitHub reports the fork: the page notices on its own (it asks every few seconds).
      const asked = seen.options;
      g.fork = 'ok';
      g.app = 'missing';
      const install = p.getByRole('link', { name: 'Install Arrow’s app ↗' });
      await install.waitFor({ timeout: 15000 });
      assert(seen.options > asked, 'polled');
      assert.match(
        await install.getAttribute('href'),
        /^https:\/\/github\.com\/apps\/arrow-shared-cad\/installations\/new\/permissions\?suggested_target_id=23&repository_ids%5B%5D=42$/,
      );
      await install.click();
      g.app = 'ok';
      // Back from GitHub's tab: the page checks again right away.
      await p.evaluate(() => window.dispatchEvent(new Event('focus')));
      await button(p, 'Check geometry').waitFor();
      assert.equal(await p.locator('.line').innerText(), 'The pull request will say: Proposed by @dev via Arrow Shared CAD.');
      await button(p, 'Check geometry').click();
      await button(p, 'Open public PR').click();
      await p.getByText('A maintainer starts the checks on your first PR.').waitFor();
      assert.equal(seen.writes[0].mode, 'personal');
      assert.equal(seen.writes[0].confirm.credit, 'dev');
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log(
        'PASS GitHub path: connect, CLA, fork, app one step at a time; I’m done, polling and return detection; first-PR note',
      );
    }

    // Arrow's CLA list is down: say so, offer to check again, never a way to submit.
    {
      const { ctx, p, seen } = await open(browser, site, {
        login: 'dev',
        published: {},
        options: () => ({
          managed: 'sign-in',
          credit: null,
          personal: { ...githubPath({ cla: 'unavailable', fork: 'ok', app: 'ok' }) },
        }),
      });
      await p.getByText('Arrow’s CLA list isn’t responding, so nothing can be submitted until it is.').waitFor();
      assert.equal(await p.getByRole('link', { name: 'Sign the CLA ↗' }).count(), 0);
      assert.equal(await button(p, 'Check geometry').count(), 0);
      assert.equal(await button(p, 'Open public PR').count(), 0);
      const asked = seen.options;
      const again = p.waitForResponse((r) => r.url().endsWith('/api/cad/github/publish-options'));
      await button(p, 'Check again').click();
      await again;
      assert.equal(seen.options, asked + 1);
      await p.getByText('Arrow’s CLA list isn’t responding, so nothing can be submitted until it is.').waitFor();
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS CLA list down: explained, check again, nothing to submit');
    }

    // On a phone the steps and the agreement fit the screen.
    {
      const { ctx, p, seen } = await open(browser, site, {
        login: null,
        width: 390,
        published: {},
        options: () => ({ managed: 'cla', credit: member, personal: { state: 'connect', cla: null } }),
      });
      await p.getByRole('heading', { name: 'Accept Arrow’s contributor agreement' }).waitFor();
      const overflow = await p.locator('article.propose').evaluate((el) => el.scrollWidth - el.clientWidth);
      assert(overflow <= 1, 'no sideways scrolling: ' + overflow);
      await p.getByLabel('Use my GitHub account', { exact: true }).check();
      // One Connect GitHub on the page: the first step of the GitHub path.
      await button(p, 'Connect GitHub').waitFor();
      assert.equal(await button(p, 'Connect GitHub').count(), 1);
      assert(await p.locator('article.propose').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS phone width: agreement and steps fit');
    }
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
