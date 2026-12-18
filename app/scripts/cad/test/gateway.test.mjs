import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { githubGateway } from '../github-gateway.mjs';
import { actorList } from '../publishing.mjs';

const origin = 'https://app.example.test';

// A gateway with GitHub sign-in, a stand-in publisher and a GitHub that knows two users by token.
async function start(blocked) {
  const published = [];
  const users = { 'token-7': { login: 'spammer', id: 7 }, 'token-8': { login: 'maker', id: 8 } };
  let nextToken = 'token-7';
  const gateway = githubGateway({
    origin, clientId: 'app', secret: 'server-test-only', blocked, projects: ['caribou'],
    publish: async ({ route, current, auth }) => {
      published.push({ route, login: current?.login ?? null, auth: auth ?? null });
      return { ok: true };
    },
    fetchImpl: async (url, options) => {
      if (url === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: nextToken });
      if (url === 'https://api.github.com/user') {
        return Response.json(users[options.headers.Authorization.replace('Bearer ', '')]);
      }
      throw Error('Unexpected request ' + url);
    },
  });
  const server = createServer(gateway).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const api = 'http://127.0.0.1:' + server.address().port + '/api/cad/github/';
  let cookie = '';
  const post = (route, args = {}) => fetch(api + route, {
    method: 'POST',
    headers: { origin, cookie, 'Content-Type': 'application/json', Authorization: 'Bearer arrow-test' },
    body: JSON.stringify({ project: 'caribou', ...args }),
  });
  // Connect GitHub as the user behind `token`; returns the callback's response.
  async function signIn(token) {
    nextToken = token;
    const startResponse = await post('connect', { project: 'caribou' });
    cookie = startResponse.headers.get('set-cookie').split(';')[0];
    const state = new URL((await startResponse.json()).url).searchParams.get('state');
    const callback = await fetch(api + 'callback?state=' + state + '&code=sample', { redirect: 'manual', headers: { cookie } });
    const issued = callback.headers.get('set-cookie');
    if (issued) cookie = issued.split(';')[0];
    return callback;
  }
  return { server, post, signIn, published, cookie: () => cookie, api };
}

test('sessions: a flood of unfinished sign-ins never blocks one; an account keeps its newest five sessions', async () => {
  const { server, signIn, cookie, api } = await start(new Set());
  const session = async (with_) => (await (await fetch(api + 'session', {
    method: 'POST', headers: { origin, cookie: with_, 'Content-Type': 'application/json' }, body: '{"project":"caribou"}',
  })).json()).login;
  try {
    // More sign-ins started and never finished than the table used to hold in all (2,000).
    for (let i = 0; i < 2100; i++) {
      const started = await fetch(api + 'connect', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
        body: '{"project":"caribou"}' });
      assert.equal(started.status, 200);
      await started.arrayBuffer();
    }
    assert.equal((await signIn('token-8')).status, 303, 'a real sign-in still completes');
    const first = cookie();
    assert.equal(await session(first), 'maker');
    // The same account signing in from six more browsers (fresh cookies): it keeps its newest five.
    const fresh = async () => {
      const started = await fetch(api + 'connect', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
        body: '{"project":"caribou"}' });
      const jar = started.headers.get('set-cookie').split(';')[0];
      const state = new URL((await started.json()).url).searchParams.get('state');
      const back = await fetch(api + 'callback?state=' + state + '&code=sample', { redirect: 'manual', headers: { cookie: jar } });
      assert.equal(back.status, 303);
      return back.headers.get('set-cookie').split(';')[0];
    };
    const cookies = [first];
    for (let i = 0; i < 6; i++) cookies.push(await fresh());
    const who = await Promise.all(cookies.map(session));
    assert.deepEqual(who, [null, null, 'maker', 'maker', 'maker', 'maker', 'maker']);
    // Another account is untouched by it.
    assert.equal((await signIn('token-7')).status, 303);
    assert.equal(await session(cookie()), 'spammer');
    assert.equal(await session(cookies.at(-1)), 'maker');
  } finally {
    server.close();
  }
});

test('denylist: a blocked GitHub account is refused at sign-in and gets no session', async () => {
  const { server, post, signIn, published } = await start(actorList('github:7'));
  try {
    const callback = await signIn('token-7');
    assert.equal(callback.status, 403);
    assert.match((await callback.json()).error, /can’t use Arrow’s Shared CAD/);
    assert.match(callback.headers.get('set-cookie'), /Max-Age=0/);
    assert.deepEqual(await (await post('session')).json(), { configured: true, login: null, dual: true });
    // Without a GitHub session the publisher still answers (for the Arrow path), as nobody on GitHub.
    assert.equal((await post('publish-options')).status, 200);
    assert.equal(published.at(-1).login, null);
  } finally {
    server.close();
  }
});

test('denylist: a session whose account is blocked later is ended on its next request, on every route', async () => {
  const blocked = new Set();
  const { server, post, signIn, published } = await start(blocked);
  try {
    for (const route of ['publish-options', 'publish', 'check', 'accept-cla', 'list', 'session', 'disconnect']) {
      blocked.clear();
      assert.equal((await signIn('token-8')).status, 303);
      assert.equal((await (await post('session')).json()).login, 'maker');
      blocked.add('github:8');
      const refused = await post(route);
      assert.equal(refused.status, 403, route);
      assert.match((await refused.json()).error, /can’t use/);
      assert.match(refused.headers.get('set-cookie'), /Max-Age=0/);
      // The session is gone: the same cookie now reaches nobody's GitHub account.
      assert.equal((await (await post('session')).json()).login, null, route);
    }
    assert.equal(published.length, 0);
  } finally {
    server.close();
  }
});

test('the publisher answers its four routes, accept-cla included, with the Arrow sign-in passed through', async () => {
  const { server, post, signIn, published } = await start(new Set());
  try {
    await signIn('token-8');
    for (const route of ['publish-options', 'check', 'publish', 'accept-cla']) assert.equal((await post(route)).status, 200, route);
    assert.deepEqual(published.map((p) => p.route), ['publish-options', 'check', 'publish', 'accept-cla']);
    assert(published.every((p) => p.login === 'maker' && p.auth === 'Bearer arrow-test'));
  } finally {
    server.close();
  }
});

test('public reads are gzipped for a browser that accepts it; nothing else is', async () => {
  const { request } = await import('node:http');
  const { gunzipSync } = await import('node:zlib');
  const document = JSON.stringify({ features: [{ id: 1, name: 'x'.repeat(50000) }] });
  const gateway = githubGateway({ origin, projects: ['caribou'], reader: async (route, args) =>
    route === 'read' ? { path: 'pt1.5/cad/solidcraft/' + args.name + '.json', sha: 'a'.repeat(40), document } : { designs: [] } });
  const server = createServer(gateway).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = (route, encoding) => new Promise((resolve, reject) => {
    const body = JSON.stringify({ project: 'caribou', name: 'frame', sha: 'a'.repeat(40) });
    const r = request({ host: '127.0.0.1', port: server.address().port, path: '/api/cad/github/' + route, method: 'POST',
      headers: { origin, 'Content-Type': 'application/json', ...(encoding ? { 'Accept-Encoding': encoding } : {}) } }, res => {
      const parts = [];
      res.on('data', d => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    r.on('error', reject);
    r.end(body);
  });
  try {
    const zipped = await call('read', 'gzip, deflate, br');
    assert.equal(zipped.status, 200);
    assert.equal(zipped.headers['content-encoding'], 'gzip');
    assert.equal(zipped.headers.vary, 'Accept-Encoding');
    assert.equal(Number(zipped.headers['content-length']), zipped.body.length);
    assert.ok(zipped.body.length < 2000);
    assert.equal(JSON.parse(gunzipSync(zipped.body)).document, document);
    const plain = await call('read');
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(JSON.parse(plain.body).document, document);
    // A small answer, and anything that isn't the public reader's (the session), stay as they are.
    assert.equal((await call('list', 'gzip')).headers['content-encoding'], undefined);
    assert.equal((await call('session', 'gzip')).headers['content-encoding'], undefined);
  } finally { server.close(); }
});
