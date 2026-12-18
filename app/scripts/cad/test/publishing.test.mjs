import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  publisher,
  installationGrants,
  arrowAccount,
  configuredPublisher,
  creditName,
  actorList,
  publishingMode,
} from '../publishing.mjs';
import { CLA_LIST, CLA_SHA256 } from '../cla.mjs';

const managed = 1498783466,
  org = 95196043;
const base = 'a'.repeat(40),
  head = 'b'.repeat(40),
  tree = 'c'.repeat(40),
  blob = 'd'.repeat(40);
const current = { id: 23, login: 'dev', token: 'user' };
const sample = JSON.stringify({ format: 'solidcraft/92', params: [{ name: 'width', expr: '96 mm' }], features: [] });
const markerKey = Buffer.from('test-only marker key');
const AUTH = 'Bearer ' + 'x'.repeat(48);
// Anything shaped like an email address.
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
// A member as arrowAccount reports them: named, anonymous tag, CLA accepted.
const MEMBER = {
  id: 'member:0123456789abcdef',
  anonymous: 'Arrow member 0123456789abcdef',
  name: 'Ada Lovelace',
  member: true,
  cla: 'accepted',
};

// A publisher wired to a fake GitHub, Arrow's CLA list, an Arrow account and a geometry gate.
//   bot: Submit through Arrow (managed) or Use my GitHub account (personal)
//   over: caribou, name, cla (true | false | 'down' | 'error'), who (Arrow identity overrides or null),
//         openPulls (open upstream PRs), notOnMain, pilot, blocked, preview, lost, corrupt, badHead,
//         moved, missing, noInstall, unselected, target, noLabel, noPatch, association, credit
function fixture(bot = true, over = {}) {
  const caribou = !!over.caribou;
  const project = caribou ? 'caribou' : 'quiver';
  const name = over.name || (caribou ? 'frame' : 'plate');
  const root = '/repos/Arrow-air/project-' + project,
    file = 'cad/solidcraft/' + name + '.json';
  const source = caribou ? 1196226257 : 899092559,
    managedFork = caribou ? 1498818175 : 1498783466;
  const doc = caribou
    ? JSON.stringify({
        ...JSON.parse(sample),
        features: [
          {
            type: 'import',
            id: 114,
            file: '01_Frame.step',
            step: '',
            step_blob: 'blobs/' + '4'.repeat(64) + '.step',
          },
        ],
      })
    : sample;
  const writes = [],
    calls = [];
  const owner = bot ? 'Arrow-air' : 'dev',
    repo = (bot ? 'Arrow-air/cad-submissions-' : 'dev/project-') + project;
  const id = bot ? managedFork : 42,
    fork = '/repos/' + repo;
  const target = {
    id,
    full_name: repo,
    owner: { id: bot ? org : 23, login: owner },
    parent: { full_name: root.slice(7), id: source },
    fork: true,
    private: false,
  };
  const seen = { cla: 0, labels: [], patches: [], grants: [] };
  let branch, opened, pr;
  const gh = async (u, o) => {
    const url = new URL(u),
      path = url.pathname;
    if (u.startsWith(CLA_LIST + '?')) {
      seen.cla++;
      assert.equal(url.searchParams.get('checkContributor'), 'dev');
      assert.equal(o.redirect, 'error');
      const cla = over.cla ?? true;
      if (cla === 'down') throw Error('offline');
      if (cla === 'error') return Response.json({ error: 'checkContributor querystring parameter missing', success: false });
      return Response.json({ isContributor: cla === true });
    }
    assert.equal(url.origin, 'https://api.github.com');
    const token = o.headers.Authorization,
      method = o.method || 'GET';
    calls.push({ path, token, method });
    const body = o.body && JSON.parse(o.body);
    if (body) writes.push({ path, token, method, body });
    const ok = (x) => Response.json(x),
      miss = () => new Response(null, { status: 404 });
    if (path === '/user') return ok({ login: 'dev', id: 23 });
    if (path === '/user/installations')
      return ok({
        installations: over.noInstall
          ? []
          : [
              {
                id: 7,
                account: { type: 'User', id: 23 },
                app_id: 6240131,
                repository_selection: 'selected',
                permissions: { contents: 'write' },
              },
            ],
      });
    if (path === '/user/installations/7/repositories') return ok({ repositories: over.unselected ? [] : [target] });
    if (bot && path === '/repos/dev/project-' + project) return miss();
    if (path === fork) return over.missing ? miss() : ok({ ...target, ...over.target });
    if (path === root + '/git/ref/heads/main') return ok({ object: { sha: over.moved ? tree : base } });
    if (path === root + '/git/commits/' + base) return ok({ tree: { sha: tree } });
    if (path === root + '/git/trees/' + base || path === fork + '/git/trees/' + head) {
      const listed = !(over.notOnMain && path.startsWith(root));
      return ok({ sha: tree, tree: listed ? [{ path: file, type: 'blob', mode: '100644', sha: blob, size: doc.length }] : [] });
    }
    if (path === root + '/git/blobs/' + blob) return new Response(doc.replace('96 mm', '80 mm'));
    if (path === fork + '/git/blobs/' + blob) return new Response(over.corrupt ? doc + ' ' : doc);
    if (path === fork + '/git/blobs') return ok({ sha: blob });
    if (path === fork + '/git/trees') return ok({ sha: tree });
    if (path === fork + '/git/commits') return ok({ sha: head });
    if (path === fork + '/git/refs') {
      branch = body.ref.slice(11);
      return ok({ ref: body.ref });
    }
    if (path.startsWith(fork + '/git/ref/heads/')) return branch ? ok({ object: { sha: head } }) : miss();
    if (path === fork + '/commits/' + head) return ok({ files: [{ filename: file }], parents: [{ sha: base }] });
    if (path === root + '/pulls' && !body) {
      // The open-PR count pages through every open PR; the reuse checks ask for this branch only.
      const page = url.searchParams.get('page');
      if (page) return ok(page === '1' ? over.openPulls || [] : []);
      return ok(opened ? [pr] : []);
    }
    if (path === root + '/pulls' && body) {
      opened = true;
      pr = {
        number: 45,
        title: body.title,
        body: body.body,
        state: 'open',
        author_association: over.association || 'FIRST_TIME_CONTRIBUTOR',
        user: { id: bot ? 999 : 23 },
        base: { sha: base, ref: 'main', repo: { id: source } },
        head: { sha: head, ref: branch, repo: { id: over.badHead ? 99 : id } },
      };
      if (over.lost) throw Error('lost');
      return ok(pr);
    }
    if (path === root + '/pulls/45' && method === 'PATCH') {
      if (over.noPatch) return new Response(null, { status: 403 });
      seen.patches.push(body.body);
      pr = { ...pr, body: body.body };
      return ok(pr);
    }
    if (path === root + '/issues/45/labels') {
      if (over.noLabel) return new Response(null, { status: 403 });
      seen.labels.push(...body.labels);
      return ok(body.labels.map((label) => ({ name: label })));
    }
    throw Error('Unexpected API operation: ' + path);
  };
  let accepted;
  const gate = {
    check: async (id, a) => {
      if (over.broken) throw Error('Rebuild failed');
      accepted = [id, a.base_sha, a.name, a.document];
      return { bodies: 63 };
    },
    receipt: (id, a) => {
      if (JSON.stringify(accepted) !== JSON.stringify([id, a.base_sha, a.name, a.document])) throw Error('Check this draft');
    },
  };
  const who = over.who === null ? null : { ...MEMBER, ...over.who };
  const account = {
    identify: async (auth) => (auth ? who : null),
    acceptCla: async (auth, input) => {
      seen.accepted = input;
      return { accepted: true, accepted_at: '2026-12-16T23:00:00Z' };
    },
  };
  const pub = publisher({
    gate,
    pilot: over.pilot ?? null,
    blocked: over.blocked,
    preview: !!over.preview,
    account,
    markerKey,
    grants: async (project, side, f) => {
      seen.grants.push(side);
      return f(side);
    },
    fetchImpl: gh,
  });
  const mode = bot ? 'managed' : 'personal';
  const credit = bot ? (over.preview ? 'GitHub @dev' : (over.credit ?? MEMBER.name)) : 'dev';
  const args = {
    project,
    document: doc,
    name,
    base_sha: base,
    body: 'checked',
    title: 'Widen',
    mode,
    confirm: { project, name, base, mode, public: true, repo, credit },
  };
  // Managed requests carry an Arrow sign-in and (by default) no GitHub session.
  const hit = (d = {}, github = bot && !over.preview ? null : current, route = 'publish', auth = AUTH) =>
    pub({ current: github, route, args: { ...args, ...d }, auth });
  const check = (d = {}) =>
    hit({ ...d, confirm: { ...args.confirm, public: false, ...d.confirm } }, bot && !over.preview ? null : current, 'check');
  const options = (github = current, auth = AUTH) => pub({ current: github, route: 'publish-options', args: { project }, auth });
  return { hit, check, options, pub, calls, writes, args, seen, root, fork };
}
const gitWrites = (f) => f.writes.filter((w) => w.path.startsWith(f.fork + '/git/'));
const pullWrites = (f) => f.writes.filter((w) => w.path === f.root + '/pulls');

for (const bot of [true, false]) {
  const mode = bot ? 'managed' : 'personal';
  test(mode + ': only the pinned fork receives Git writes and one upstream PR; identical retry is safe', async () => {
    const f = fixture(bot);
    const opts = await f.options();
    assert.equal(opts.managed, 'ready');
    assert.equal(opts.personal.state, bot ? 'create' : 'ready');
    assert.equal(f.writes.length, 0);
    f.calls.length = 0;
    const result = await f.hit();
    assert.equal(result.number, 45);
    assert.equal((await f.hit()).head_sha, head);
    assert.deepEqual(
      gitWrites(f).map((r) => r.path),
      ['blobs', 'trees', 'commits', 'refs'].map((op) => f.fork + '/git/' + op),
    );
    assert.equal(pullWrites(f).length, 1);
    assert.equal(gitWrites(f)[1].body.tree.length, 1);
    assert.equal(gitWrites(f)[1].body.tree[0].path, 'cad/solidcraft/plate.json');
    assert.deepEqual(gitWrites(f)[2].body.parents, [base]);
    assert.match(gitWrites(f)[3].body.ref, /^refs\/heads\/cad\/plate-[0-9a-f]{16}$/);
    for (const c of f.calls) {
      const upstream = c.path.startsWith(f.root);
      assert.equal(
        c.token,
        'Bearer ' + (bot ? (upstream ? 'source' : 'fork') : c.path.endsWith('/labels') ? 'source' : 'user'),
        c.path,
      );
    }
    const pr = pullWrites(f)[0];
    assert.equal(pr.body.maintainer_can_modify, false);
    assert.equal(pr.body.head_repo, bot ? 'cad-submissions-quiver' : undefined);
  });
  test(mode + ': identity, destinations, projects, public consent and source revision are checked', async () => {
    const f = fixture(bot);
    for (const d of [
      { confirm: null },
      { name: '../x' },
      { project: 'caribou' },
      { project: 'unknown' },
      { confirm: { ...f.args.confirm, public: false } },
      { confirm: { ...f.args.confirm, credit: 'other' } },
      { confirm: { ...f.args.confirm, repo: 'other/fork' } },
    ])
      await assert.rejects(f.hit(d));
    await assert.rejects(bot ? f.hit({}, null, 'publish', null) : f.hit({}, null));
    assert.equal(f.writes.length, 0);
    for (const bad of [
      { target: { private: true } },
      { target: { id: 1 } },
      { target: { parent: { id: 3 } } },
      { target: { owner: { id: 1, login: 'dev' } } },
      { missing: true },
      { moved: true },
    ]) {
      const g = fixture(bot, bad);
      await assert.rejects(g.hit());
      assert.equal(g.writes.length, 0);
    }
  });
  test(mode + ': recover existing PR after lost result, never repeat writes', async () => {
    const f = fixture(bot, { lost: true });
    await assert.rejects(f.hit(), /did not respond/);
    const again = await f.hit();
    assert.equal(again.number, 45);
    assert.equal(gitWrites(f).length, 4);
    assert.equal(pullWrites(f).length, 1);
    // The PR found again still gets its review link: nobody edited it in between.
    assert.equal(again.review_link, true);
    assert.match(f.seen.patches[0], /Review in 3D: https:\/\/app\.arrowair\.com\/#\/quiver\/overview\/cad\?pr=45$/m);
  });
  test(mode + ': the PR says who proposed it and links its 3D review; the commit says the same, never an email', async () => {
    const f = fixture(bot, { association: 'FIRST_TIME_CONTRIBUTOR' });
    const result = await f.hit();
    const credit = bot ? 'Ada Lovelace' : '@dev';
    const created = pullWrites(f)[0].body.body;
    assert.match(created, new RegExp('^checked\\n\\n---\\nProposed by ' + credit + ' via Arrow Shared CAD\\.', 'm'));
    assert.equal(f.seen.patches.length, 1);
    const final = f.seen.patches[0];
    assert(final.startsWith(created.split('\n\n<!--')[0].trimEnd()));
    assert.match(final, /^Review in 3D: https:\/\/app\.arrowair\.com\/#\/quiver\/overview\/cad\?pr=45$/m);
    assert.equal(result.review_url, 'https://app.arrowair.com/#/quiver/overview/cad?pr=45');
    assert.equal(result.first_pr, true);
    assert.deepEqual(result.labels, ['cad']);
    assert.deepEqual(f.seen.labels, ['cad']);
    assert.equal(gitWrites(f)[2].body.message, 'Widen\n\nProposed by ' + credit + ' via Arrow Shared CAD.');
    for (const w of f.writes) assert.doesNotMatch(JSON.stringify(w.body), EMAIL);
    // Only Arrow-path PRs carry the CLA note and the hidden submitter marker.
    assert.equal(/Arrow’s CLA was accepted in the app \(agreement [0-9a-f]{12}\)/.test(final), bot);
    assert.equal(/<!-- arrow-shared-cad submitter [0-9a-f]{32} -->$/.test(final), bot);
    const later = fixture(bot, { association: 'CONTRIBUTOR' });
    assert.equal((await later.hit()).first_pr, false);
  });
  test(mode + ': a refused label or description edit leaves the PR standing', async () => {
    const f = fixture(bot, { noLabel: true, noPatch: true });
    const result = await f.hit();
    assert.equal(result.number, 45);
    assert.deepEqual(result.labels, []);
    assert.equal(result.review_link, false);
    assert.equal(result.review_url, 'https://app.arrowair.com/#/quiver/overview/cad?pr=45');
  });
}

test('managed: the member chooses named or anonymous credit; the server decides what either says', async () => {
  const named = fixture(true);
  await named.hit({ login: 'fake', author: 'fake', branch: 'main', repo: 'evil/fork' });
  assert.match(pullWrites(named)[0].body.body, /Proposed by Ada Lovelace via Arrow Shared CAD\./);
  assert.doesNotMatch(pullWrites(named)[0].body.body, /Arrow member/);
  assert.equal(
    named.calls.some((r) => r.path.startsWith('/user')),
    false,
  );
  const anonymous = fixture(true, { credit: MEMBER.anonymous });
  await anonymous.hit();
  assert.match(pullWrites(anonymous)[0].body.body, /Proposed by Arrow member 0123456789abcdef via Arrow Shared CAD\./);
  assert.doesNotMatch(JSON.stringify(anonymous.writes), /Ada Lovelace/);
  // A forged credit, or a named credit for a member whose name can't be used, is refused.
  for (const [over, credit] of [
    [{}, 'Thomas Garrison'],
    [{ who: { name: null } }, 'Ada Lovelace'],
    [{ who: { name: null } }, ''],
  ]) {
    const f = fixture(true, over);
    await assert.rejects(f.hit({ confirm: { ...f.args.confirm, credit } }), /publishing identity/);
    assert.equal(f.writes.length, 0);
  }
  const g = fixture(true, { corrupt: true });
  await assert.rejects(g.hit(), /different design/);
  assert.equal(gitWrites(g).length, 4);
  assert.equal(pullWrites(g).length, 0);
  const h = fixture(true, { badHead: true });
  await assert.rejects(h.hit(), /different PR/);
});

test('managed CLA: a member must accept the pinned text in the app before checking or publishing', async () => {
  for (const [cla, state, status] of [
    ['missing', 'cla', 403],
    ['unavailable', 'unavailable', 503],
  ]) {
    const f = fixture(true, { who: { cla } });
    const opts = await f.options(null);
    assert.equal(opts.managed, state);
    assert.equal(opts.credit.name, 'Ada Lovelace');
    await assert.rejects(f.hit(), (e) => e.status === status && /CLA/.test(e.message));
    await assert.rejects(f.check(), (e) => e.status === status);
    assert.equal(f.writes.length, 0);
  }
  const outsider = fixture(true, { who: { member: false } });
  assert.equal((await outsider.options(null)).managed, 'join');
  await assert.rejects(outsider.hit(), /Join Arrow/);
  const signedOut = fixture(true, { who: null });
  assert.equal((await signedOut.options(null, null)).managed, 'sign-in');
  await assert.rejects(signedOut.hit({}, null, 'publish', null), /Sign in to Arrow/);
});

test('managed CLA acceptance: tick, full name and the current text, recorded as the person', async () => {
  const f = fixture(true, { who: { cla: 'missing' } });
  const accept = (d) =>
    f.pub({
      route: 'accept-cla',
      current: null,
      auth: AUTH,
      args: { project: 'quiver', sha256: CLA_SHA256, agree: true, full_name: ' Ada Lovelace ', ...d },
    });
  for (const [d, pattern] of [
    [{ agree: false }, /I agree/],
    [{ sha256: '0'.repeat(64) }, /out of date/],
    [{ full_name: '  ' }, /full name/],
    [{ full_name: 'x'.repeat(201) }, /full name/],
    [{ full_name: 'Ada\nLovelace' }, /full name/],
    [{ entity: 'e'.repeat(201) }, /entity/],
  ]) {
    await assert.rejects(accept(d), pattern);
  }
  assert.equal(f.seen.accepted, undefined);
  assert.deepEqual(await accept({ entity: ' Analytical Engines Ltd, CEO ' }), {
    accepted: true,
    accepted_at: '2026-12-16T23:00:00Z',
  });
  assert.deepEqual(f.seen.accepted, { fullName: 'Ada Lovelace', entity: 'Analytical Engines Ltd, CEO' });
  const signedOut = fixture(true, { who: null });
  await assert.rejects(
    signedOut.pub({
      route: 'accept-cla',
      current: null,
      auth: null,
      args: { project: 'quiver', sha256: CLA_SHA256, agree: true, full_name: 'A' },
    }),
    /Sign in/,
  );
});

test("personal CLA: the connected login must be on Arrow's CLA list, checked by this server before submitting", async () => {
  const unsigned = fixture(false, { cla: false });
  const opts = await unsigned.options();
  assert.equal(opts.personal.state, 'cla');
  assert.equal(opts.personal.cla, 'unsigned');
  // The fork and the app are already set up: the page shows those steps as done.
  assert.equal(opts.personal.fork, 'ok');
  assert.equal(opts.personal.app, 'ok');
  await assert.rejects(unsigned.hit(), (e) => e.status === 403 && /CLA/.test(e.message));
  await assert.rejects(unsigned.check(), /CLA/);
  assert.equal(unsigned.writes.length, 0);
  for (const cla of ['down', 'error']) {
    const down = fixture(false, { cla });
    const state = await down.options();
    assert.equal(state.personal.state, 'cla');
    assert.equal(state.personal.cla, 'unavailable');
    await assert.rejects(down.hit(), (e) => e.status === 503 && /isn’t responding/.test(e.message));
    assert.equal(down.writes.length, 0);
  }
  const signed = fixture(false);
  assert.equal((await signed.options()).personal.cla, 'signed');
  assert.equal((await signed.hit()).number, 45);
  // A signature is remembered (10 minutes): the submission didn't ask the list again.
  assert.equal(signed.seen.cla, 1);
});

test('personal setup: each step in order, with the install link preselecting the fork; never creates or broadens access', async () => {
  for (const [o, state] of [
    [{ missing: true }, 'create'],
    [{ noInstall: true }, 'install'],
    [{ unselected: true }, 'install'],
    [{ target: { private: true } }, 'conflict'],
  ]) {
    const f = fixture(false, o);
    const personal = (await f.options()).personal;
    assert.equal(personal.state, state);
    await assert.rejects(f.hit());
    assert.equal(f.writes.length, 0);
    if (state === 'install') {
      assert.equal(
        personal.install,
        'https://github.com/apps/arrow-shared-cad/installations/new/permissions?suggested_target_id=23&repository_ids%5B%5D=42',
      );
      assert.equal(personal.link, o.unselected ? 'https://github.com/settings/installations/7' : undefined);
    }
  }
  const f = fixture(false);
  assert.deepEqual((await f.options(null)).personal, { state: 'connect', cla: null });
  assert.equal(f.seen.cla, 0);
});

test('open-PR limit: at most 3 open CAD PRs per person upstream, counted before any write', async () => {
  const mine = { user: { id: 23 }, head: { ref: 'cad/plate-1234', repo: { id: 42 } }, body: '' };
  const theirs = { user: { id: 77 }, head: { ref: 'cad/plate-9999', repo: { id: 43 } }, body: '' };
  const notCad = { user: { id: 23 }, head: { ref: 'fix-readme', repo: { id: 42 } }, body: '' };
  const full = fixture(false, {
    openPulls: [
      mine,
      { ...mine, head: { ...mine.head, ref: 'cad/a' } },
      { ...mine, head: { ...mine.head, ref: 'cad/b' } },
      theirs,
      notCad,
    ],
  });
  await assert.rejects(full.hit(), /3 open CAD pull requests/);
  assert.equal(full.writes.length, 0);
  const room = fixture(false, { openPulls: [mine, mine, theirs, notCad] });
  assert.equal((await room.hit()).number, 45);

  // Arrow-path PRs all come from Arrow's fork: the hidden marker says whose they are. Learn the
  // marker this member's next PR would carry, then fill their quota with PRs that carry it.
  const probe = fixture(true);
  await probe.hit();
  const marker = pullWrites(probe)[0].body.body.match(/<!-- arrow-shared-cad submitter [0-9a-f]{32} -->/)[0];
  const ref = pullWrites(probe)[0].body.head.split(':')[1];
  const member = { user: { id: 999 }, head: { ref, repo: { id: managed } }, body: 'x\n\n' + marker };
  const others = [
    { ...member, head: { ...member.head, ref: 'cad/plate-0000' } },
    { ...member, body: 'no marker' },
  ];
  const quota = fixture(true, { openPulls: [member, member, member] });
  await assert.rejects(quota.hit(), /3 open CAD pull requests/);
  assert.equal(quota.writes.length, 0);
  // Another member's PRs (another marker), or PRs without one, don't count against this member.
  const free = fixture(true, { openPulls: [member, member, ...others, ...others] });
  assert.equal((await free.hit()).number, 45);
  // The marker doesn't reveal the member: their anonymous tag and name are nowhere in it.
  assert.doesNotMatch(marker, /0123456789abcdef|Ada/);
});

test('denylist: CAD_BLOCKED_ACTORS is refused on every publishing route, for both paths', async () => {
  const blocked = actorList('github:23, member:0123456789abcdef, nonsense, github:0');
  assert.deepEqual([...blocked], ['github:23', 'member:0123456789abcdef']);
  for (const bot of [true, false]) {
    const f = fixture(bot, { blocked });
    await assert.rejects(f.options(), /can’t propose/);
    await assert.rejects(f.hit(), /can’t propose/);
    await assert.rejects(f.check(), /can’t propose/);
    assert.equal(f.writes.length, 0);
  }
  const f = fixture(true, { blocked, who: { cla: 'missing' } });
  await assert.rejects(
    f.pub({
      route: 'accept-cla',
      current: null,
      auth: AUTH,
      args: { project: 'quiver', sha256: CLA_SHA256, agree: true, full_name: 'A' },
    }),
    /can’t propose/,
  );
  assert.equal(f.seen.accepted, undefined);
  // Someone else's identities are unaffected.
  const other = fixture(false, { blocked: actorList('github:24,member:fedcba9876543210') });
  assert.equal((await other.hit()).number, 45);
});

test('pilot and open: the pilot admits only its actors under the same rules; open admits everyone the rules allow', async () => {
  const pilot = actorList('member:0123456789abcdef');
  const inPilot = fixture(true, { pilot });
  assert.equal((await inPilot.options()).managed, 'ready');
  assert.equal((await inPilot.options()).personal.state, 'restricted');
  await assert.rejects(fixture(false, { pilot }).hit());
  assert.equal((await inPilot.hit()).number, 45);
  // In the pilot the CLA is still required.
  await assert.rejects(fixture(true, { pilot, who: { cla: 'missing' } }).hit(), /CLA/);
  const open = fixture(false, { pilot: null });
  assert.equal((await open.options()).personal.state, 'ready');
  assert.equal((await open.hit()).number, 45);

  assert.equal(publishingMode('open'), 'open');
  assert.equal(publishingMode('dual'), 'open');
  assert.equal(publishingMode('pilot'), 'pilot');
  for (const off of [undefined, '', 'on', 'OPEN', 'true']) assert.equal(publishingMode(off), null);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = {
    CAD_APP_KEY_B64: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
    CAD_ARROW_AUTH_URL: 'https://auth.example',
    CAD_ARROW_ANON_KEY: 'public',
    CAD_CHECK_TOKEN: 'f'.repeat(64),
  };
  const read = async () => ({});
  for (const [mode, actors, on] of [
    ['open', '', true],
    ['dual', '', true],
    ['pilot', 'member:0123456789abcdef', true],
    ['pilot', '', false],
    [undefined, '', false],
    ['off', '', false],
  ]) {
    assert.equal(
      typeof configuredPublisher({ ...env, CAD_PUBLISHING: mode, CAD_PILOT_ACTORS: actors }, { read }),
      on ? 'function' : 'undefined',
      String(mode),
    );
  }
  assert.equal(configuredPublisher({ ...env, CAD_PUBLISHING: 'open' }), undefined, 'no geometry check, no publishing');
  assert.throws(
    () => configuredPublisher({ ...env, CAD_PUBLISHING: 'open', CAD_ARROW_AUTH_URL: '' }, { read }),
    /Arrow authentication/,
  );
});

test('preview: invited GitHub users submit through Arrow under their GitHub name, no Arrow account', async () => {
  const f = fixture(true, { preview: true });
  const opts = await f.options(current, null);
  assert.equal(opts.managed, 'ready');
  assert.deepEqual(opts.credit, { name: null, anonymous: 'GitHub @dev' });
  await f.hit();
  assert.match(pullWrites(f)[0].body.body, /Proposed by GitHub @dev via Arrow Shared CAD\./);
  await assert.rejects(f.pub({ route: 'accept-cla', current, auth: null, args: { project: 'quiver' } }), /Arrow account/);
});

test('Arrow account: verified user and membership; name and CLA from their own rows; never the email or account id', async () => {
  const id = 'e3438a17-021c-4ab9-98ec-236fefd64ed3';
  const rows = { members: [], accepted: [], claStatus: 200 };
  const requests = [];
  const account = arrowAccount('https://auth.example', 'public', async (url, o) => {
    assert.equal(o.headers.Authorization, AUTH);
    assert.equal(o.headers.apikey, 'public');
    assert.equal(o.redirect, 'error');
    requests.push({ url, method: o.method, body: o.body && JSON.parse(o.body) });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id, role: 'authenticated', email: 'ada.l@example.org' });
    if (url.includes('/rest/v1/sa_members?')) return Response.json(rows.members);
    if (url.includes('/rest/v1/sa_cad_cla_acceptances?')) return Response.json(rows.accepted, { status: rows.claStatus });
    if (url.endsWith('/rest/v1/rpc/sa_cad_accept_cla')) return rows.rpc();
    throw Error('Unexpected ' + url);
  });
  assert.equal(await account.identify(null), null);
  await assert.rejects(account.identify('Bearer short'), /Sign in/);
  const outsider = await account.identify(AUTH);
  assert.equal(outsider.member, false);
  assert.match(outsider.anonymous, /^Arrow member [a-f0-9]{16}$/);
  rows.members = [{ user_id: id, display_name: 'Ada Lovelace' }];
  assert.deepEqual(await account.identify(AUTH), { ...outsider, member: true, name: 'Ada Lovelace', cla: 'missing' });
  rows.accepted = [{ cla_sha256: CLA_SHA256 }];
  assert.equal((await account.identify(AUTH)).cla, 'accepted');
  assert(requests.some((r) => r.url.includes('cla_sha256=eq.' + CLA_SHA256)));
  rows.claStatus = 404; // the migration isn't applied yet
  assert.equal((await account.identify(AUTH)).cla, 'unavailable');
  rows.claStatus = 200;
  // A name that is still the email default is never published.
  for (const display of ['ada.l', 'Ada.L', 'ada.l-2']) {
    rows.members = [{ user_id: id, display_name: display }];
    const who = await account.identify(AUTH);
    assert.equal(who.name, null, display);
    assert(!JSON.stringify(who).includes(id));
    assert.doesNotMatch(JSON.stringify(who), EMAIL);
  }
  rows.rpc = () =>
    Response.json({
      user_id: id,
      cla_sha256: CLA_SHA256,
      full_name: 'Ada Lovelace',
      entity: null,
      accepted_at: '2026-12-16T23:00:00Z',
    });
  assert.deepEqual(await account.acceptCla(AUTH, { fullName: 'Ada Lovelace', entity: '' }), {
    accepted: true,
    accepted_at: '2026-12-16T23:00:00Z',
  });
  assert.deepEqual(requests.at(-1).body, { p_sha256: CLA_SHA256, p_full_name: 'Ada Lovelace', p_entity: null });
  rows.rpc = () => Response.json({ code: '22023', message: 'Enter your full name (up to 200 characters).' }, { status: 400 });
  await assert.rejects(account.acceptCla(AUTH, { fullName: 'x' }), /full name/);
  rows.rpc = () => Response.json({ code: '42501', message: 'permission denied for function sa_cad_accept_cla' }, { status: 401 });
  await assert.rejects(
    account.acceptCla(AUTH, { fullName: 'x' }),
    (e) => e.status === 401 && !/permission denied/.test(e.message),
  );
  assert.equal(configuredPublisher({}), undefined);
});

test('credit names: plain text that mentions, links and formats nothing; never an email default', () => {
  assert.equal(creditName('Ada Lovelace'), 'Ada Lovelace');
  assert.equal(creditName('thomasgarrison'), 'thomasgarrison');
  assert.equal(creditName('  José  Ñúñez-O’Brien '), 'José Ñúñez-O’Brien');
  assert.equal(creditName('@octocat'), 'octocat');
  assert.equal(creditName('[click](https://evil.example) <b>x</b> **bold** #12'), 'click https evil.example b x b bold 12');
  assert.equal(creditName('x'.repeat(120)).length, 80);
  for (const unusable of ['', '   ', '@@@', '<>', null, undefined, 42, 'www.evil.example'])
    assert.equal(creditName(unusable), null, String(unusable));
  assert.equal(creditName('jane.doe', 'jane.doe@example.org'), null);
  assert.equal(creditName('Jane.Doe-3', 'jane.doe@example.org'), null);
  assert.equal(creditName('jane.doe-x', 'jane.doe@example.org'), 'jane.doe-x');
  assert.equal(creditName('Jane Doe', 'jane.doe@example.org'), 'Jane Doe');
});

test('separate installation grants: issue exact repo and permission, revoke even on failure', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let last,
    revoked = 0;
  const grants = installationGrants(privateKey.export({ type: 'pkcs8', format: 'pem' }), async (url, o) => {
    if (o.method === 'DELETE') {
      revoked++;
      return new Response(null, { status: 204 });
    }
    assert(url.endsWith('/app/installations/193428694/access_tokens'));
    last = JSON.parse(o.body);
    return Response.json({
      token: 'narrow',
      permissions: last.permissions,
      repositories: [{ id: last.repository_ids[0], private: false }],
    });
  });
  await grants('quiver', 'fork', async () => {});
  assert.deepEqual(last, { repository_ids: [managed], permissions: { contents: 'write' } });
  await assert.rejects(
    grants('longshot', 'source', async () => {
      throw Error('stop');
    }),
  );
  assert.deepEqual(last, { repository_ids: [1205681800], permissions: { contents: 'read', pull_requests: 'write' } });
  await grants('caribou', 'source', async () => {});
  assert.deepEqual(last, { repository_ids: [1196226257], permissions: { contents: 'read', pull_requests: 'write' } });
  await grants('caribou', 'fork', async () => {});
  assert.deepEqual(last, { repository_ids: [1498818175], permissions: { contents: 'write' } });
  assert.equal(revoked, 4);
  await assert.rejects(grants('unconfigured', 'source', async () => {}));
});

for (const bot of [true, false]) {
  test(
    'Caribou ' + (bot ? 'managed' : 'personal') + ': keep the import, reject changed hashes and never write to main',
    async () => {
      const f = fixture(bot, { caribou: true });
      await assert.rejects(f.hit(), /Check this draft/);
      assert.equal(f.writes.length, 0);
      const broken = fixture(bot, { caribou: true, broken: true });
      await assert.rejects(broken.check(), /Rebuild failed/);
      await assert.rejects(broken.hit(), /Check this draft/);
      assert.equal(broken.writes.length, 0);
      const outside = fixture(bot, { caribou: true, pilot: new Set(['github:555']) });
      await assert.rejects(outside.check());
      await assert.rejects(outside.hit());
      assert.equal(outside.writes.length, 0);
      assert.equal((await f.check()).bodies, 63);
      assert.equal(f.writes.length, 0);
      await assert.rejects(f.hit({ document: f.args.document + ' ' }), /Check this draft/);
      await assert.rejects(f.hit({ confirm: { ...f.args.confirm, public: false } }), /confirm/);
      await assert.rejects(f.hit({ document: f.args.document.replace('4'.repeat(64), '5'.repeat(64)) }));
      await assert.rejects(f.hit({ document: f.args.document.replace('"step":""', '"step":"payload"') }));
      assert.equal(f.writes.length, 0);
      const change = await f.hit();
      assert.equal(change.number, 45);
      assert.equal(change.review_url, 'https://app.arrowair.com/#/caribou/overview/cad?pr=45');
      assert.equal(pullWrites(f).length, 1);
      const fork = bot ? 'Arrow-air/cad-submissions-caribou' : 'dev/project-caribou';
      assert(gitWrites(f).every((w) => w.path.startsWith('/repos/' + fork + '/git/')));
      assert.match(f.writes.find((w) => w.path.endsWith('/git/refs')).body.ref, /^refs\/heads\/cad\//);
    },
  );
  test(
    'Caribou ' + (bot ? 'managed' : 'personal') + ': the landing gear publishes like frame and mounts once it is on main',
    async () => {
      const gear = fixture(bot, { caribou: true, name: 'landing-gear' });
      await gear.check({ name: 'landing-gear' });
      const change = await gear.hit();
      assert.equal(change.number, 45);
      assert.equal(gitWrites(gear)[1].body.tree[0].path, 'cad/solidcraft/landing-gear.json');
      // Not at the base commit yet (before Caribou #79): refused before any write.
      const early = fixture(bot, { caribou: true, name: 'landing-gear', notOnMain: true });
      await early.check();
      await assert.rejects(early.hit(), /existing sections only/);
      assert.equal(early.writes.length, 0);
      const unknown = fixture(bot, { caribou: true, name: 'wing' });
      await unknown.check();
      await assert.rejects(unknown.hit(), /Unsupported publication target/);
      assert.equal(unknown.writes.length, 0);
      // Section 10, Longshot, went with the 17 Dec release (18 Dec, Caribou #88): no Caribou section now.
      const longshot = fixture(bot, { caribou: true, name: 'longshot' });
      await longshot.check();
      await assert.rejects(longshot.hit(), /Unsupported publication target/);
      assert.equal(longshot.writes.length, 0);
    },
  );
}
