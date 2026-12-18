// An in-memory GitHub for the pictures tests: Git objects (blobs with GitHub's own ids, flat trees),
// refs, pull requests and comments for a few repositories. Enough of the REST API for github.mjs and
// review-images.mjs to run end to end. Not a test file itself (no .test.mjs).
import { createHash } from 'node:crypto';

const sha1 = (...parts) => {
  const h = createHash('sha1');
  for (const p of parts) h.update(p);
  return h.digest('hex');
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const missing = () => json({ message: 'Not Found' }, 404);

// repos: [{full, id, owner: {login, id}, parent?: {full_name, id}}]; the first is the upstream.
// user: who a user token is ({login, id, token}). installations: what /user/installations lists.
// refuse(method, path, body): a Response to send instead, e.g. a 500.
export function fakeGitHub({ repos, user = { login: 'dev', id: 23, token: 'user' }, installations = [], refuse = () => null }) {
  const blobs = new Map(), trees = new Map(), commits = new Map();
  const refs = new Map(repos.map((r) => [r.full, new Map()]));
  const info = new Map(repos.map((r) => [r.full, r]));
  const calls = [], pulls = [], comments = [];
  let serial = 0;

  const blob = (bytes) => {
    const id = sha1('blob ' + bytes.length + '\0', bytes);
    blobs.set(id, Buffer.from(bytes));
    return id;
  };
  const tree = (entries) => {
    const id = sha1('tree\0' + JSON.stringify([...entries].sort()));
    trees.set(id, new Map(entries));
    return id;
  };
  const commit = (treeId, parents, message) => {
    const id = sha1('commit\0' + treeId + '\0' + parents.join(',') + '\0' + message + '\0' + serial++);
    commits.set(id, { tree: treeId, parents, message });
    return id;
  };
  const treeOf = (id) => trees.get(commits.get(id)?.tree ?? id);
  // A repository's files at a branch, path → bytes.
  function files(full, branch) {
    const at = refs.get(full)?.get(branch);
    if (!at) return null;
    return new Map([...treeOf(at)].map(([path, id]) => [path, blobs.get(id)]));
  }
  function seed(full, branch, entries, message = 'seed') {
    const t = tree(Object.entries(entries).map(([path, text]) => [path, blob(Buffer.from(text))]));
    const c = commit(t, [], message);
    for (const r of [full, ...repos.filter((x) => x.parent?.full_name === full).map((x) => x.full)]) refs.get(r).set(branch, c);
    return c;
  }
  function changed(from, to) {
    const a = treeOf(from) || new Map(), b = treeOf(to);
    const out = [];
    for (const [path, id] of b) if (a.get(path) !== id) out.push({ filename: path, status: a.has(path) ? 'modified' : 'added', sha: id });
    for (const path of a.keys()) if (!b.has(path)) out.push({ filename: path, status: 'removed' });
    return out;
  }
  function pullView(p) {
    return { ...p, changed_files: changed(p.base.sha, p.head.sha).length, head: { ...p.head }, base: { ...p.base } };
  }

  async function fetchImpl(url, opts = {}) {
    const u = new URL(url), method = opts.method || 'GET', path = u.pathname;
    const body = opts.body ? JSON.parse(opts.body) : null;
    const token = opts.headers?.Authorization?.replace(/^Bearer /, '') ?? null;
    calls.push({ method, path, search: u.search, token, body });
    const refused = refuse(method, path, body);
    if (refused) return refused;
    if (u.origin !== 'https://api.github.com') throw Error('Unexpected address: ' + url);
    if (path === '/user') return json({ login: user.login, id: user.id });
    if (path === '/user/installations') return json({ installations });
    const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path);
    if (!m || !info.has(m[1])) return missing();
    const full = m[1], rest = m[2] || '', repo = info.get(full), branches = refs.get(full);
    if (!rest) return json({ id: repo.id, full_name: full, owner: repo.owner, parent: repo.parent, fork: !!repo.parent, private: false });
    let x;
    if (method === 'GET' && (x = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) {
      const at = branches.get(x[1]);
      return at ? json({ ref: 'refs/heads/' + x[1], object: { sha: at, type: 'commit' } }) : missing();
    }
    if (method === 'GET' && (x = /^\/git\/commits\/([0-9a-f]{40})$/.exec(rest))) {
      const c = commits.get(x[1]);
      return c ? json({ sha: x[1], tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })) }) : missing();
    }
    if (method === 'GET' && (x = /^\/git\/trees\/([0-9a-f]{40})$/.exec(rest))) {
      const t = treeOf(x[1]);
      if (!t) return missing();
      return json({ sha: commits.get(x[1])?.tree ?? x[1], truncated: false,
        tree: [...t].map(([p, id]) => ({ path: p, type: 'blob', mode: '100644', sha: id, size: blobs.get(id).length })) });
    }
    if (method === 'GET' && (x = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest))) {
      const b = blobs.get(x[1]);
      if (!b) return missing();
      if (opts.headers?.Accept?.includes('raw')) return new Response(b);
      return json({ sha: x[1], content: b.toString('base64'), encoding: 'base64', size: b.length });
    }
    if (method === 'POST' && rest === '/git/blobs') return json({ sha: blob(Buffer.from(body.content, 'base64')) }, 201);
    if (method === 'POST' && rest === '/git/trees') {
      const base = body.base_tree ? trees.get(body.base_tree) : new Map();
      if (!base) return json({ message: 'base tree' }, 422);
      const next = new Map(base);
      for (const e of body.tree) next.set(e.path, e.sha);
      return json({ sha: tree(next) }, 201);
    }
    if (method === 'POST' && rest === '/git/commits') return json({ sha: commit(body.tree, body.parents, body.message) }, 201);
    if (method === 'POST' && rest === '/git/refs') {
      const name = body.ref.replace(/^refs\/heads\//, '');
      if (branches.has(name)) return json({ message: 'Reference already exists' }, 422);
      branches.set(name, body.sha);
      return json({ ref: body.ref, object: { sha: body.sha } }, 201);
    }
    if (method === 'PATCH' && (x = /^\/git\/refs\/heads\/(.+)$/.exec(rest))) {
      const now = branches.get(x[1]);
      if (!now) return missing();
      if (!body.force && !commits.get(body.sha)?.parents.includes(now)) return json({ message: 'Update is not a fast forward' }, 422);
      branches.set(x[1], body.sha);
      return json({ ref: 'refs/heads/' + x[1], object: { sha: body.sha } });
    }
    if (method === 'GET' && (x = /^\/commits\/([0-9a-f]{40})$/.exec(rest))) {
      const c = commits.get(x[1]);
      if (!c) return missing();
      return json({ sha: x[1], parents: c.parents.map((sha) => ({ sha })), files: changed(c.parents[0], x[1]), commit: { tree: { sha: c.tree } } });
    }
    if (method === 'GET' && (x = /^\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(rest))) {
      return json({ merge_base_commit: { sha: x[1] }, files: changed(x[1], x[2]) });
    }
    if (method === 'GET' && rest === '/pulls') {
      const q = u.searchParams, state = q.get('state'), head = q.get('head');
      const list = pulls.filter((p) => p.repo === full && (state === 'all' || p.state === state) && (!head || p.label === head));
      if (q.get('page') && q.get('page') !== '1') return json([]);
      return json(list.map(pullView));
    }
    if (method === 'POST' && rest === '/pulls') {
      const [owner, branch] = body.head.split(':');
      const from = body.head_repo ? owner + '/' + body.head_repo : [...info.keys()].find((r) => r.startsWith(owner + '/') && info.get(r).parent?.full_name === full);
      const at = refs.get(from)?.get(branch);
      if (!at) return json({ message: 'head' }, 422);
      const p = { repo: full, number: 40 + pulls.length + 5, title: body.title, body: body.body, state: 'open', merged_at: null,
        label: body.head, user: { login: token === user.token ? user.login : 'arrow-shared-cad[bot]', id: token === user.token ? user.id : 999 },
        author_association: 'FIRST_TIME_CONTRIBUTOR', head: { sha: at, ref: branch, repo: { id: info.get(from).id }, label: body.head },
        base: { sha: refs.get(full).get('main'), ref: 'main', repo: { id: repo.id } } };
      pulls.push(p);
      return json(pullView(p), 201);
    }
    const pr = (x = /^\/(?:pulls|issues)\/(\d+)(\/.*)?$/.exec(rest)) && pulls.find((p) => p.repo === full && p.number === Number(x[1]));
    if (pr && method === 'GET' && !x[2]) return json(pullView(pr));
    if (pr && method === 'PATCH' && !x[2]) {
      pr.body = body.body;
      return json(pullView(pr));
    }
    if (pr && method === 'POST' && x[2] === '/labels') return json(body.labels.map((name) => ({ name })));
    if (pr && method === 'POST' && (x[2] === '/comments' || x[2] === '/reviews')) {
      comments.push({ number: pr.number, kind: x[2].slice(1), ...body });
      return json({ id: comments.length, commit_id: body.commit_id, html_url: 'https://github.com/' + full + '/pull/' + pr.number + '#c' + comments.length }, 201);
    }
    throw Error('Unexpected API call: ' + method + ' ' + path);
  }
  return { fetchImpl, calls, pulls, comments, refs, files, seed, blobOf: (id) => blobs.get(id) };
}
