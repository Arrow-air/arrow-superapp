// Pictures of the change and images in comments (Julius's review feedback on Caribou #84).
// Production build, real DOM and WebGL (SwiftShader), stubbed CAD API and SolidCraft reader frames:
// no GitHub, Arrow or CAD engine requests leave the browser. The server's own decoder checks what
// the page sends (scripts/cad/review-images.mjs).
const { chromium } = require('playwright-core');
const { createServer } = require('node:http');
const assert = require('node:assert/strict');

const project = 'caribou', name = 'mounts-and-guides', repo = 'Arrow-air/project-caribou';
const base_sha = 'b'.repeat(40), head_sha = 'c'.repeat(40);
const GUIDE = 'ST-MOUNT-004-BatGuide_v4_B';
const OTHER = GUIDE + ' (' + GUIDE + ' [BatGuide_RB_N]:1)';
// A section with one linked part placed twice and a plate; the draft cuts the shared part.
const section = {
  format: 'solidcraft/92', name, params: [],
  components: [{ id: 1, name: GUIDE }],
  occurrences: [{ id: 10, component: 1, parent: 0, name: GUIDE + ' [BatGuide_LB_P]:1' }, { id: 11, component: 1, parent: 0, name: GUIDE + ' [BatGuide_RB_N]:1' }],
  body_components: { [GUIDE]: 1, Plate: 0 },
  features: [{ id: 1, type: 'import', step_blob: 'blobs/4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106.step' }],
};
const before = JSON.stringify(section);
const after = JSON.stringify({ ...section, features: [...section.features, { id: 2, type: 'extrude', name: 'Cable cut', component: 1, bodies: [GUIDE] }] });

// The SolidCraft reader frame (bridge.html?mesh=inline): boxes, the guides notched in the draft.
function reader() {
  const channel = new MessageChannel(), port = channel.port1;
  const box = (a, b) => ({
    positions: [a[0], a[1], a[2], b[0], a[1], a[2], b[0], b[1], a[2], a[0], b[1], a[2], a[0], a[1], b[2], b[0], a[1], b[2], b[0], b[1], b[2], a[0], b[1], b[2]],
    index: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
  });
  const join = (...parts) => {
    const positions = [], index = [];
    for (const p of parts) { index.push(...p.index.map(i => i + positions.length / 3)); positions.push(...p.positions); }
    return { positions: new Float32Array(positions), index: new Uint16Array(index) };
  };
  const guide = (x, cut) => cut ? join(box([x, 10, 5], [x + 20, 20, 18]), box([x, 10, 18], [x + 10, 20, 25])) : join(box([x, 10, 5], [x + 20, 20, 25]));
  let cut = false;
  port.onmessage = ({ data: { method, text, request } }) => {
    if (method === 'load') {
      cut = JSON.parse(text).features.some(f => f.id === 2);
      port.postMessage({ count: 3 });
    }
    if (method === 'mesh') port.postMessage({ request, count: 3, meshes: [
      { name: 'Plate', visible: true, tolerance: 0.05, ...join(box([0, 0, 0], [100, 60, 5])) },
      { name: 'ST-MOUNT-004-BatGuide_v4_B', visible: true, tolerance: 0.05, ...guide(10, cut) },
      { name: 'ST-MOUNT-004-BatGuide_v4_B (ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]:1)', visible: true, tolerance: 0.05, ...guide(60, cut) },
    ] });
  };
  parent.postMessage('arrow.package.v1', '*', [channel.port2]);
}

const button = (p, label) => p.getByRole('button', { name: label, exact: true });
const rawUrl = (path) => 'https://raw.githubusercontent.com/Arrow-air/cad-submissions-caribou/review-images/' + path;
const pictureUrls = (head) => ['iso', 'facing'].flatMap(view => ['before', 'after', 'overlay'].map((state, i) =>
  rawUrl('proposals/' + head + '/' + view + '-' + state + '-' + String(i).repeat(16) + '.png')));

async function run() {
  const { production } = await import('../scripts/cad/production.mjs');
  const { encodePng, preparePictures, reencode } = await import('../scripts/cad/review-images.mjs');
  const tile = await encodePng({ width: 80, height: 56, channels: 3, pixels: Buffer.alloc(80 * 56 * 3, 120) });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  const server = createServer(production({})).listen(0, '127.0.0.1');
  await new Promise(ok => server.once('listening', ok));
  const site = 'http://127.0.0.1:' + server.address().port;

  // One page with the API stubbed; session(), review() and status() say what this case needs.
  async function open({ session, review, status, options, path = '' }) {
    const ctx = await browser.newContext({ viewport: { width: 1340, height: 900 } });
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    const seen = { issues: [], prompts: [], writes: [], discuss: [], bridges: 0, images: [] };
    p.on('pageerror', e => seen.issues.push(e.message));
    p.on('dialog', d => { seen.prompts.push(d.message()); return d.accept(); });
    ctx.on('page', tab => { if (tab !== p) void tab.close(); });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url());
      if (u.hostname === 'raw.githubusercontent.com') {
        seen.images.push(u.href);
        return r.fulfill({ contentType: 'image/png', body: tile });
      }
      if (u.hostname === 'cad-editor.arrowair.com' && u.pathname === '/bridge.html' && u.searchParams.get('mesh') === 'inline') {
        seen.bridges++;
        return r.fulfill({ contentType: 'text/html', body: '<script>(' + reader.toString() + ')()</script>' });
      }
      if (u.origin !== site) return r.abort();
      if (!u.pathname.startsWith('/api/cad/github/')) return r.continue();
      const data = q.postDataJSON();
      switch (u.pathname.split('/').pop()) {
        case 'session': return r.fulfill({ json: session() });
        case 'list': return r.fulfill({ json: { repo, base_sha, pulls: [], designs: [{ name, path: 'pt1.5/cad/solidcraft/' + name + '.json' }] } });
        case 'read': return r.fulfill({ json: { sha: base_sha, document: before } });
        case 'review': return r.fulfill({ json: review(data.number) });
        case 'status': return r.fulfill({ json: status() });
        case 'publish-options': return r.fulfill({ json: options() });
        case 'check': return r.fulfill({ json: { version: '0.67.0', features: 2, bodies: 3, warnings: 0, until: Date.now() + 900000, volume_mm3: 1, sha256: '0'.repeat(64) } });
        case 'publish':
          seen.writes.push(data);
          return r.fulfill({ json: { number: 101, title: data.title, url: 'https://github.com/' + repo + '/pull/101', head_sha, mode: data.mode,
            review_url: 'https://app.arrowair.com/#/caribou/overview/cad?pr=101', picture_count: data.pictures ? data.pictures.images.length : 0 } });
        case 'discuss':
          seen.discuss.push(data);
          return r.fulfill({ json: { event: data.event, head_sha, url: 'https://github.com/' + repo + '/pull/84#c1', moved: false } });
        default: seen.issues.push(u.pathname); return r.abort();
      }
    });
    await p.goto(site + '/#/caribou/overview/cad' + path, { waitUntil: 'domcontentloaded' });
    return { ctx, p, seen };
  }

  try {
    // ---- The draft panel: pictures first, framed on one placement, then into the proposal ----
    {
      const member = { name: 'Ada Lovelace', anonymous: 'Arrow member 0123456789abcdef' };
      const { ctx, p, seen } = await open({
        session: () => ({ configured: true, dual: true, login: null }),
        options: () => ({ pilot: false, checkRequired: true, repo: 'Arrow-air/cad-submissions-caribou', login: null, managed: 'ready',
          credit: member, personal: { state: 'connect', cla: null }, pictures: true }),
      });
      await p.locator('.design, .assembly, .box').first().waitFor();
      await p.evaluate(d => new Promise((ok, fail) => {
        const req = indexedDB.open('arrow-cad-github', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('drafts', 'readwrite');
          tx.objectStore('drafts').put(d, d.project);
          tx.oncomplete = () => { req.result.close(); ok(); };
          tx.onabort = fail;
        };
        req.onerror = fail;
      }), { version: 1, project, name, repo, base_sha, document: after, before, title: 'Battery guides: open the cable path', body: 'Cut on the shared guide.',
        summary: true, saved_at: Date.now() });
      await p.reload({ waitUntil: 'domcontentloaded' });
      const pictures = p.getByRole('region', { name: 'Pictures of the change' });
      await pictures.waitFor();
      // After a reload the draft's meshes aren't on the page: one button reads them (stub frames here).
      await pictures.getByText(/They need this draft’s 3D shapes/).waitFor();
      assert.equal(seen.bridges, 0, 'nothing is read before asking');
      // The publish step says there are no pictures yet, and proposing without them stays possible.
      await p.getByText(/No pictures of the change yet/).waitFor();
      await button(pictures, 'Make pictures').click();
      const strip = pictures.getByRole('group', { name: 'Pictures of the change in this draft' });
      await strip.waitFor({ timeout: 30000 });
      const images = strip.locator('img');
      assert.equal(await images.count(), 6, 'Before, After and Overlay for the iso view and the view facing the change');
      const alts = await images.evaluateAll(list => list.map(i => i.alt));
      assert.deepEqual(alts, ['Before, iso view', 'After, iso view', 'Overlay, iso view',
        'Before, facing the change', 'After, facing the change', 'Overlay, facing the change']);
      const sizes = await images.evaluateAll(list => Promise.all(list.map(async i => {
        await i.decode();
        return [i.naturalWidth, i.naturalHeight, (await (await fetch(i.src)).blob()).size, i.src.slice(0, 5)];
      })));
      for (const [w, h, bytes, scheme] of sizes) {
        assert.deepEqual([w, h, scheme], [800, 560, 'blob:']);
        assert(bytes < 200 * 1024, 'aim ≤ 200 KB, got ' + bytes);
      }
      assert.match(await pictures.innerText(), /ST-MOUNT-004 BatGuide_v4_B: 1 of 2 placements shown\./);
      // At the top of the draft panel: above the title and description.
      const order = await p.evaluate(() => {
        const strip = document.querySelector('[aria-label="Pictures of the change in this draft"]');
        const title = document.querySelector('.compose input');
        return !!(strip.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      assert(order, 'pictures come before the draft’s title');
      // The two views differ and the three states differ (they are real renders, not one image).
      const digests = await images.evaluateAll(list => Promise.all(list.map(async i => {
        const buf = await (await fetch(i.src)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).slice(0, 6).join('.');
      })));
      assert.equal(new Set(digests).size, 6);

      // Proposing: the pictures go with it, and the server's decoder accepts every one.
      const tick = p.getByLabel('Show the 6 pictures of the change in the description');
      assert(await tick.isChecked());
      await p.getByText('Arrow’s app keeps them public in Arrow-air/cad-submissions-caribou, so GitHub shows them in the pull request.').waitFor();
      await button(p, 'Check geometry').click();
      await button(p, 'Open public PR').click();
      await p.getByText('Its description shows 6 pictures of the change.').waitFor();
      assert.match(seen.prompts.at(-1), /With 6 pictures of the change, stored in Arrow-air\/cad-submissions-caribou\./);
      const sent = seen.writes[0].pictures;
      assert.deepEqual(sent.linked, { part: 'ST-MOUNT-004 BatGuide_v4_B', of: 2 });
      assert.deepEqual(sent.images.map(i => i.view + ':' + i.state), ['iso:before', 'iso:after', 'iso:overlay', 'facing:before', 'facing:after', 'facing:overlay']);
      const accepted = await preparePictures(sent);
      // CAD_PICTURES_OUT=<dir> keeps what the server would store, to look at them.
      if (process.env.CAD_PICTURES_OUT) {
        const { mkdirSync, writeFileSync } = require('node:fs');
        mkdirSync(process.env.CAD_PICTURES_OUT, { recursive: true });
        for (const i of accepted.images) writeFileSync(process.env.CAD_PICTURES_OUT + '/' + i.view + '-' + i.state + '.png', i.png);
      }
      assert.equal(accepted.images.length, 6);
      assert(accepted.images.every(i => i.width === 800 && i.height === 560 && i.png.length < 200 * 1024));
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS draft pictures: made on request, 6 × 800×560 PNG under 200 KB, one placement of a linked part, sent with the proposal and accepted by the server');
    }

    // ---- The review page: the description's pictures first, without SolidCraft ----
    {
      let pictures = { head: head_sha, images: [...pictureUrls(head_sha).map((url, i) => ({ url, view: i < 3 ? 'iso' : 'facing', state: ['before', 'after', 'overlay'][i % 3] })),
        { url: 'https://evil.example/pixel.png', view: 'iso', state: 'after' }] };
      const { ctx, p, seen } = await open({
        path: '?pr=84',
        session: () => ({ configured: true, dual: true, pilot: true, login: null }),
        review: number => ({ number, name, title: 'Battery guides: open the cable path', before, after, base_sha, head_sha,
          url: 'https://github.com/' + repo + '/pull/' + number, pictures }),
        status: () => ({ number: 84, url: 'https://github.com/' + repo + '/pull/84', title: 'x', author: 'thomasg-testing', draft: false, state: 'open',
          head_sha, head_label: 'thomasg-testing:cad/x', base_ref: 'main', mergeable_state: 'blocked', changed_files: 1, commits: 1, updated_at: null,
          links: { conversation: 'https://github.com/' + repo + '/pull/84', files: '', checks: '', commits: '' }, reviews: [], comments: [], comments_total: 0, checks: [], statuses: null }),
      });
      const region = p.getByRole('region', { name: 'Pictures of the change' });
      await region.waitFor();
      const strip = region.getByRole('group', { name: 'Pictures of the change from the pull request' });
      assert.deepEqual(await strip.locator('img').evaluateAll(list => list.map(i => i.getAttribute('src'))), pictureUrls(head_sha));
      await strip.locator('img').first().evaluate(i => i.decode());
      assert.match(await region.innerText(), /ST-MOUNT-004 BatGuide_v4_B: 1 of 2 placements shown\./);
      assert(await p.evaluate(() => !!(document.querySelector('[aria-labelledby="review-pictures"]')
        .compareDocumentPosition([...document.querySelectorAll('button')].find(b => b.textContent === 'Compare in 3D')) & Node.DOCUMENT_POSITION_FOLLOWING)),
        'pictures come before Compare in 3D');
      assert.equal(seen.bridges, 0, 'no SolidCraft');
      assert(!seen.images.some(u => u.includes('evil')), 'only Arrow’s addresses load');
      assert.equal(await region.getByText(/These show commit/).count(), 0);
      // A later head: the pictures say which commit they show.
      pictures = { ...pictures, head: 'd'.repeat(40), images: pictureUrls('d'.repeat(40)).map((url, i) => ({ url, view: i < 3 ? 'iso' : 'facing', state: ['before', 'after', 'overlay'][i % 3] })) };
      await button(p, 'Refresh status').waitFor();
      await p.evaluate(() => { location.hash = '#/caribou/overview/cad?pr=85'; });
      await p.getByText(/These show commit dddddddd; the pull request is now at cccccccc\./).waitFor();
      // A pull request without pictures (opened on GitHub): nothing new on the page.
      pictures = null;
      await p.evaluate(() => { location.hash = '#/caribou/overview/cad?pr=86'; });
      await p.getByRole('heading', { name: 'Checks and discussion' }).waitFor();
      await p.getByRole('button', { name: 'Compare in 3D' }).waitFor();
      assert.equal(await p.getByRole('region', { name: 'Pictures of the change' }).count(), 0);
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS review pictures: from the description, first on the page, no SolidCraft, only Arrow’s addresses, older commit named, none for GitHub-opened PRs');
    }

    // ---- The comment box: off in the pilot, connect first, then write with images ----
    {
      const pull = { number: 84, url: 'https://github.com/' + repo + '/pull/84', title: 'x', author: 'thomasg-testing', draft: false, state: 'open',
        head_sha, head_label: 'thomasg-testing:cad/x', base_ref: 'main', mergeable_state: 'blocked', changed_files: 1, commits: 1, updated_at: null,
        links: { conversation: 'https://github.com/' + repo + '/pull/84', files: '', checks: '', commits: '' }, reviews: [], checks: [], statuses: null,
        comments: [
          { user: 'julius-eng', created_at: null, url: null, body: 'Looks good.\n\n![Image 1](' + rawUrl('pulls/84/0123456789abcdef.png') + ')\n\n<sub>Arrow Shared CAD · reviewed at ' + head_sha + '</sub>' },
          { user: 'alperenag', created_at: null, url: null, body: 'From GitHub: <img width="300" alt="clearance" src="https://github.com/user-attachments/assets/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b" />' },
          { user: 'mallory', created_at: null, url: null, body: '![pixel](https://evil.example/track.png) <script>alert(1)</script>' },
        ],
        comments_total: 3 };
      let session = { configured: true, dual: true, pilot: true, login: null };
      const { ctx, p, seen } = await open({ path: '?pr=84', session: () => session, status: () => pull,
        review: number => ({ number, name, title: 'Battery guides', before, after, base_sha, head_sha, url: pull.url, pictures: null }) });
      const box = p.getByRole('article', { name: 'Pull request status and discussion' });
      await box.getByText('Commenting here opens when proposals open to everyone. Until then, comment on GitHub, where you can paste images.').waitFor();
      assert.equal(await box.locator('textarea').count(), 0, 'no box to type in when nothing can be posted');
      const github = box.getByRole('link', { name: 'Comment on GitHub ↗' });
      assert.equal(await github.getAttribute('href'), pull.url);
      // Comments as Markdown: Arrow's and GitHub's images show, any other is a link, HTML is text.
      const shown = await box.locator('.comments img').evaluateAll(list => list.map(i => i.getAttribute('src')));
      assert.deepEqual(shown, [rawUrl('pulls/84/0123456789abcdef.png'), 'https://github.com/user-attachments/assets/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b']);
      assert.equal(await box.getByRole('link', { name: 'Image: pixel' }).getAttribute('href'), 'https://evil.example/track.png');
      assert.match(await box.locator('.comments').innerText(), /<script>alert\(1\)<\/script>/);
      assert.doesNotMatch(await box.locator('.comments').innerText(), /<sub>/);
      assert(!seen.images.some(u => u.includes('evil')));

      // The page reads the session again when it opens another pull request.
      session = { configured: true, dual: true, login: null, images: true };
      await p.evaluate(() => { location.hash = '#/caribou/overview/cad?pr=85'; });
      await button(p, 'Connect GitHub to comment').waitFor();
      assert.equal(await box.locator('textarea').count(), 0, 'connect first, not a dead box');
      await box.getByText('Connect your GitHub account to comment or review here, with images.').waitFor();

      session = { configured: true, dual: true, login: 'alice', images: true };
      await p.evaluate(() => { location.hash = '#/caribou/overview/cad?pr=86'; });
      const note = box.getByLabel('Comment or review note');
      await note.waitFor();
      await note.fill('The cut clears the cable.');
      // Attach two files, paste a JPEG, and refuse what isn't an image or is one too many.
      const pngFile = (shade) => ({ name: 'shot-' + shade + '.png', mimeType: 'image/png', buffer: tile });
      await box.locator('input[type=file]').setInputFiles([pngFile(1), { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not an image at all') }]);
      await box.getByText('notes.png isn’t a PNG, JPEG or WebP image.').waitFor();
      await note.evaluate(async el => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 48 });
        const g = canvas.getContext('2d');
        g.fillStyle = '#c33'; g.fillRect(0, 0, 64, 48);
        const jpeg = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
        const data = new DataTransfer();
        data.items.add(new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }));
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
      const thumbs = box.getByRole('list', { name: 'Images to post' }).locator('img');
      await p.waitForFunction(() => document.querySelectorAll('[aria-label="Images to post"] img').length === 2);
      assert.equal(await note.inputValue(), 'The cut clears the cable.', 'pasting an image leaves the text alone');
      await box.locator('input[type=file]').setInputFiles([pngFile(2), pngFile(3), pngFile(4), pngFile(5)]);
      await box.getByText('Up to 5 images per post.').waitFor();
      await p.waitForFunction(() => document.querySelectorAll('[aria-label="Images to post"] img').length === 5);
      assert(await button(box, 'Attach images').isDisabled());
      await button(box, 'Remove photo.jpg').click();
      assert.equal(await thumbs.count(), 4);
      await button(box, 'Comment').click();
      await box.getByText('Posted.').waitFor();
      assert.match(seen.prompts.at(-1), /With 4 images, stored publicly in Arrow-air\/cad-submissions-caribou\./);
      const posted = seen.discuss[0];
      assert.equal(posted.body, 'The cut clears the cable.');
      assert.equal(posted.images.length, 4);
      for (const data of posted.images) assert.equal((await reencode(data, 'comment')).width, 80);
      assert.equal(await box.getByRole('list', { name: 'Images to post' }).count(), 0, 'posted images leave the box');
      assert.equal(await note.inputValue(), '');
      // An image on its own is a comment.
      await box.locator('input[type=file]').setInputFiles([pngFile(6)]);
      await p.waitForFunction(() => document.querySelectorAll('[aria-label="Images to post"] img').length === 1);
      assert(await button(box, 'Comment').isEnabled());
      assert.deepEqual(seen.issues, []);
      await ctx.close();
      console.log('PASS comment box: off in the pilot with Comment on GitHub, Connect GitHub first, then paste or attach up to 5 images; Markdown comments show only allowed images');
    }
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
