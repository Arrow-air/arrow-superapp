// Pictures of the change in a proposal (both ways to propose) and images in a comment, end to end
// through publishing.mjs, github.mjs and the gateway on an in-memory GitHub (fake-github.mjs).
// No network, no credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { deflateSync } from 'node:zlib';
import { publisher } from '../publishing.mjs';
import { githubCad } from '../github.mjs';
import { githubGateway } from '../github-gateway.mjs';
import { imageHost } from '../review-images.mjs';
import { IMAGES_BRANCH, PICTURES_HEADING, readPictures } from '../review-pictures.mjs';
import { fakeGitHub } from './fake-github.mjs';

const upstream = { full: 'Arrow-air/project-quiver', id: 899092559, owner: { login: 'Arrow-air', id: 95196043 } };
const parent = { full_name: upstream.full, id: upstream.id };
const managed = { full: 'Arrow-air/cad-submissions-quiver', id: 1498783466, owner: { login: 'Arrow-air', id: 95196043 }, parent };
const personal = { full: 'dev/project-quiver', id: 42, owner: { login: 'dev', id: 23 }, parent };
const installations = [{ id: 7, app_id: 6240131, account: { id: 23, type: 'User' }, repository_selection: 'all', permissions: { contents: 'write' } }];
const file = 'cad/solidcraft/plate.json';
const before = JSON.stringify({ format: 'solidcraft/92', params: [{ name: 'width', expr: '80 mm' }], features: [] });
const after = before.replace('80 mm', '96 mm');
const MEMBER = { id: 'member:0123456789abcdef', anonymous: 'Arrow member 0123456789abcdef', name: 'Ada Lovelace', member: true, cla: 'accepted' };
const current = { id: 23, login: 'dev', token: 'user' };
const description = 'Wider plate for the new mount.\n\n### Engineering change summary\n\n**1 parameter**';

// A small opaque PNG with a text chunk, as a browser might send (the server must drop the chunk).
function png(shade = 90, text = 'Software\0Chrome') {
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (name, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(name, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(32, 0);
  header.writeUInt32BE(24, 4);
  header[8] = 8;
  header[9] = 6;
  const rows = Buffer.alloc(24 * (1 + 32 * 4), 255);
  for (let y = 0; y < 24; y++) {
    rows[y * 129] = 0;
    for (let x = 0; x < 32; x++) rows.fill(shade, y * 129 + 1 + x * 4, y * 129 + 4 + x * 4);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('tEXt', Buffer.from(text)),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
const pictures = (n = 6) => ({
  images: ['iso', 'facing'].flatMap((view) => ['before', 'after', 'overlay'].map((state, i) => ({ view, state, data: png(60 + i * 40) }))).slice(0, n),
  linked: { part: 'ST-MOUNT-004 BatGuide_v4_B', of: 6 },
});

function setup({ grants = true, refuse } = {}) {
  const gh = fakeGitHub({ repos: [upstream, managed, personal], installations, refuse });
  const base = gh.seed(upstream.full, 'main', { [file]: before, 'README.md': 'Quiver' });
  const tokens = [];
  const pub = publisher({
    grants: grants ? async (project, side, work) => {
      tokens.push(project + ':' + side);
      return work(side === 'fork' ? 'fork-token' : 'source-token');
    } : undefined,
    account: { identify: async (auth) => (auth ? MEMBER : null) },
    markerKey: Buffer.from('test-only marker key'),
    cla: async () => 'signed',
    fetchImpl: gh.fetchImpl,
  });
  const publish = (mode, extra = {}) => {
    const bot = mode === 'managed';
    const confirm = { public: true, mode, project: 'quiver', base, name: 'plate', credit: bot ? MEMBER.name : 'dev', repo: bot ? managed.full : personal.full };
    return pub({ route: 'publish', auth: 'Bearer ' + 'x'.repeat(48), current: bot ? null : current,
      args: { project: 'quiver', mode, name: 'plate', base_sha: base, document: after, title: 'Widen the plate', body: description, confirm, ...extra } });
  };
  return { gh, pub, publish, tokens, base };
}
const writes = (gh) => gh.calls.filter((c) => c.method !== 'GET');
const stored = (gh) => gh.files(managed.full, IMAGES_BRANCH);
const pathOf = (url) => url.split('/' + IMAGES_BRANCH + '/')[1];
const chunks = (bytes) => {
  const out = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) out.push(bytes.toString('latin1', at + 4, at + 8));
  return out;
};

for (const mode of ['managed', 'personal']) {
  test(mode + ': the description shows the pictures, stored in Arrow’s submissions fork, never on the proposal branch', async () => {
    const { gh, pub, publish, base } = setup();
    assert.equal((await pub({ route: 'publish-options', args: { project: 'quiver' }, current, auth: 'Bearer ' + 'x'.repeat(48) })).pictures, true);
    const pr = await publish(mode, { pictures: pictures() });
    assert.equal(pr.picture_count, 6);
    assert.equal(pr.review_link, true);
    const body = gh.pulls[0].body;
    // Before the change summary, after the person's words, and the footer (credit, Review in 3D) after it.
    const at = body.indexOf(PICTURES_HEADING);
    assert(at > body.indexOf('Wider plate') && at < body.indexOf('### Engineering change summary'), body);
    assert(body.indexOf('Review in 3D: https://app.arrowair.com/#/quiver/overview/cad?pr=' + pr.number) > body.indexOf('### Engineering change summary'));
    assert.match(body, /<sub>ST-MOUNT-004 BatGuide_v4_B: 1 of 6 placements shown\./);
    const read = readPictures(body, 'quiver');
    assert.equal(read.head, pr.head_sha, 'pictures of the commit the PR proposes');
    assert.equal(read.images.length, 6);
    for (const image of read.images) {
      const png = stored(gh).get(pathOf(image.url));
      assert(png, image.url);
      assert.deepEqual(chunks(png), ['IHDR', 'IDAT', 'IEND'], 're-encoded: the text chunk is gone');
    }
    // The proposal branch holds the design only; upstream only has main; nobody force-pushed.
    const proposalRepo = mode === 'managed' ? managed.full : personal.full;
    const branch = [...gh.refs.get(proposalRepo).keys()].find((b) => b.startsWith('cad/'));
    assert.deepEqual([...gh.files(proposalRepo, branch).keys()].sort(), ['README.md', file]);
    assert.deepEqual([...gh.refs.get(upstream.full).keys()], ['main']);
    assert.equal(gh.refs.get(upstream.full).get('main'), base);
    assert(writes(gh).every((c) => !c.body?.force));
    // Images go in with Arrow's installation on the submissions fork; the proposal with each path's own token.
    for (const c of writes(gh)) {
      if (c.path.startsWith('/repos/' + managed.full + '/git/') && (c.path.endsWith('/git/refs/heads/' + IMAGES_BRANCH) || c.body?.ref === 'refs/heads/' + IMAGES_BRANCH)) {
        assert.equal(c.token, 'fork-token');
      }
      if (mode === 'personal' && c.path.startsWith('/repos/' + personal.full)) assert.equal(c.token, 'user');
      assert(!c.path.startsWith('/repos/' + upstream.full + '/git/'), 'no Git writes upstream: ' + c.path);
    }
    // github.mjs's review reads them back from the description, as the review page shows them.
    const review = await githubCad({ token: 'reader', fetchImpl: gh.fetchImpl }).call('review', { project: 'quiver', number: pr.number });
    assert.deepEqual(review.pictures, read);
    // Without pictures, nothing new appears in the description.
    const plain = setup();
    await plain.publish(mode);
    assert(!plain.gh.pulls[0].body.includes(PICTURES_HEADING));
    assert.equal(stored(plain.gh), null);
    assert.equal((await githubCad({ token: 'reader', fetchImpl: plain.gh.fetchImpl }).call('review', { project: 'quiver', number: plain.gh.pulls[0].number })).pictures, null);
  });
}

test('a picture that doesn’t decode stops the proposal before anything is written', async () => {
  for (const mode of ['managed', 'personal']) {
    const { gh, publish } = setup();
    const bad = pictures();
    bad.images[4] = { ...bad.images[4], data: Buffer.from('<svg onload=alert(1)>').toString('base64') };
    await assert.rejects(publish(mode, { pictures: bad }), /pictures of the change could not be read, so nothing was published/);
    await assert.rejects(publish(mode, { pictures: { images: pictures().images.slice(0, 2) } }), /could not be read/);
    assert.deepEqual(writes(gh), []);
  }
});

test('storing the pictures fails: the pull request opens without them; without Arrow’s app, pictures are refused', async () => {
  const { gh, publish } = setup({ refuse: (method, path) => (method === 'POST' && path === '/repos/' + managed.full + '/git/blobs' ? new Response('{}', { status: 500 }) : null) });
  const pr = await publish('personal', { pictures: pictures() });
  assert.equal(pr.picture_count, 0);
  assert(!gh.pulls[0].body.includes(PICTURES_HEADING));
  assert.equal(gh.pulls.length, 1);
  const bare = setup({ grants: false });
  assert.equal((await bare.pub({ route: 'publish-options', args: { project: 'quiver' }, current, auth: null })).pictures, false);
  await assert.rejects(bare.publish('personal', { pictures: pictures() }), /Pictures can’t be added on this site/);
  assert.equal((await bare.publish('personal')).number > 0, true);
});

// The gateway with a signed-in reviewer (OAuth as GitHub does it), the publisher's image host and a PR.
async function reviewing({ pilot = false, host = true, perHour = 20, files = 1 } = {}) {
  const gh = fakeGitHub({ repos: [upstream, managed, personal], installations, user: { login: 'alice', id: 31, token: 'user' } });
  const base = gh.seed(upstream.full, 'main', { [file]: before, 'cad/solidcraft/other.json': before });
  // Bob's change on his fork, and its pull request.
  const api = (path, body, method) => gh.fetchImpl('https://api.github.com' + path, { method: method || 'POST',
    headers: { Authorization: 'Bearer bob' }, body: JSON.stringify(body) }).then((r) => r.json());
  const entries = [{ path: file, sha: (await api('/repos/' + personal.full + '/git/blobs', { content: Buffer.from(after).toString('base64'), encoding: 'base64' })).sha }];
  if (files > 1) entries.push({ path: 'cad/solidcraft/other.json', sha: entries[0].sha });
  const baseTree = (await (await gh.fetchImpl('https://api.github.com/repos/' + upstream.full + '/git/commits/' + base, { headers: {} })).json()).tree.sha;
  const t = await api('/repos/' + personal.full + '/git/trees', { base_tree: baseTree, tree: entries.map((e) => ({ ...e, mode: '100644', type: 'blob' })) });
  const c = await api('/repos/' + personal.full + '/git/commits', { message: 'Widen', tree: t.sha, parents: [base] });
  await api('/repos/' + personal.full + '/git/refs', { ref: 'refs/heads/cad/plate-1', sha: c.sha });
  const pr = await api('/repos/' + upstream.full + '/pulls', { title: 'Widen', body: 'x', base: 'main', head: 'dev:cad/plate-1' });
  const images = host ? imageHost({ grants: async (project, side, work) => work('fork-token'), fetchImpl: gh.fetchImpl, perHour }) : null;
  const origin = 'https://app.example.test';
  const gateway = githubGateway({ origin, clientId: 'app', secret: 'server-test-only', pilot, images,
    fetchImpl: async (url, opts) => (url === 'https://github.com/login/oauth/access_token' ? Response.json({ access_token: 'user' }) : gh.fetchImpl(url, opts)) });
  const server = createServer(gateway).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/cad/github/';
  let cookie = '';
  const post = async (path, args) => {
    const r = await fetch(url + path, { method: 'POST', headers: { origin, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    return { status: r.status, data: await r.json() };
  };
  const signIn = async () => {
    const start = await fetch(url + 'connect', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ project: 'quiver' }) });
    cookie = start.headers.get('set-cookie').split(';')[0];
    const state = new URL((await start.json()).url).searchParams.get('state');
    const back = await fetch(url + 'callback?state=' + state + '&code=sample', { redirect: 'manual', headers: { cookie } });
    cookie = back.headers.get('set-cookie').split(';')[0];
  };
  const comment = (extra = {}) => post('discuss', { project: 'quiver', number: pr.number, head_sha: pr.head.sha, event: 'comment', confirmLogin: 'alice', ...extra });
  return { gh, pr, post, signIn, comment, close: () => server.close() };
}

test('comment images: re-encoded, stored under the pull request in Arrow’s fork, embedded so GitHub shows them', async () => {
  const r = await reviewing();
  try {
    assert.equal((await r.comment({ body: 'x', images: [png()] })).status, 403, 'needs a GitHub sign-in');
    await r.signIn();
    assert.equal((await r.post('session', { project: 'quiver' })).data.images, true);
    const posted = await r.comment({ body: 'The notch clears the cable.', images: [png(40), png(200)] });
    assert.equal(posted.status, 200, JSON.stringify(posted.data));
    const [first] = r.gh.comments;
    const lines = first.body.split('\n');
    assert.equal(lines[0], 'The notch clears the cable.');
    assert.match(lines[2], new RegExp('^!\\[Image 1\\]\\(https://raw\\.githubusercontent\\.com/Arrow-air/cad-submissions-quiver/review-images/pulls/' + r.pr.number + '/[0-9a-f]{16}\\.png\\)$'));
    assert.match(lines[3], /^!\[Image 2\]\(/);
    assert.equal(lines.at(-1), '<sub>Arrow Shared CAD · reviewed at ' + r.pr.head.sha + '</sub>');
    for (const line of lines.slice(2, 4)) {
      const png = stored(r.gh).get(line.split('/' + IMAGES_BRANCH + '/')[1].slice(0, -1));
      assert.deepEqual(chunks(png), ['IHDR', 'IDAT', 'IEND']);
    }
    // An image is a comment on its own; a review verdict can carry them too.
    assert.equal((await r.comment({ images: [png(10)] })).status, 200);
    assert.equal((await r.comment({ event: 'request_changes', body: 'See the picture', images: [png(12)] })).status, 200);
    assert.equal(r.gh.comments[2].kind, 'reviews');
    assert.match(r.gh.comments[2].body, /!\[Image 1\]/);
    // Refused before any GitHub request: a file that isn't an image, too many, not a list.
    const calls = r.gh.calls.length;
    for (const [images, error] of [[['PHN2Zz4='], /could not be read/], [Array(6).fill(png()), /up to 5 images/], ['x', /Attach an image/]]) {
      const refused = await r.comment({ body: 'x', images });
      assert.equal(refused.status, 400);
      assert.match(refused.data.error, error);
    }
    assert.equal(r.gh.calls.length, calls);
  } finally {
    r.close();
  }
});

test('comment images: only on a pull request Arrow can review, within the hourly limit; not in the pilot or without the host', async () => {
  const many = await reviewing({ files: 2 });
  try {
    await many.signIn();
    const refused = await many.comment({ body: 'x', images: [png()] });
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /only to pull requests Arrow can review here/);
    assert.equal(stored(many.gh), null, 'nothing stored');
    assert.equal(many.gh.comments.length, 0);
  } finally {
    many.close();
  }
  const limited = await reviewing({ perHour: 3 });
  try {
    await limited.signIn();
    assert.equal((await limited.comment({ body: 'x', images: [png(1), png(2)] })).status, 200);
    const over = await limited.comment({ body: 'x', images: [png(3), png(4)] });
    assert.equal(over.status, 429);
    assert.match(over.data.error, /most images Arrow takes from one person in an hour/);
    assert.equal((await limited.comment({ body: 'Text still works' })).status, 200);
  } finally {
    limited.close();
  }
  const pilot = await reviewing({ pilot: true });
  try {
    await pilot.signIn();
    assert.equal((await pilot.post('session', { project: 'quiver' })).data.images, undefined);
    const off = await pilot.comment({ body: 'x', images: [png()] });
    assert.equal(off.status, 403);
    assert.match(off.data.error, /on GitHub during the pilot/);
  } finally {
    pilot.close();
  }
  const bare = await reviewing({ host: false });
  try {
    await bare.signIn();
    assert.equal((await bare.post('session', { project: 'quiver' })).data.images, undefined);
    const off = await bare.comment({ body: 'x', images: [png()] });
    assert.equal(off.status, 403);
    assert.match(off.data.error, /can’t be attached on this site/);
    assert.equal((await bare.comment({ body: 'Plain comments still post' })).status, 200);
  } finally {
    bare.close();
  }
});
