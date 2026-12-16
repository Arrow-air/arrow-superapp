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
  return { server, post, signIn, published, cookie: () => cookie };
}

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
