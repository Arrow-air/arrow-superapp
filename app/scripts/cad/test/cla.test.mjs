import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { CLA_LIST, CLA_SHA256, claList } from '../cla.mjs';

const appRoot = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, appRoot));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('the CLA text people accept, its record and the database all name the same SHA-256', () => {
  const text = read('src/modules/cad/cla/arrow-cla.md');
  const pin = JSON.parse(read('src/modules/cad/cla/cla.json'));
  assert.equal(sha256(text), pin.sha256, 'arrow-cla.md changed: a new text needs a new hash everywhere and a new migration');
  assert.equal(CLA_SHA256, pin.sha256);
  assert.equal(pin.file, 'arrow-cla.md');
  assert.equal(pin.signing_page, 'https://www.arrowair.com/docs/contributing/cla');
  assert.match(pin.source.commit, /^[0-9a-f]{40}$/);
  assert.match(pin.source.sha256, /^[0-9a-f]{64}$/);
  assert.equal(pin.source.url, `https://github.com/${pin.source.repository}/blob/${pin.source.commit}/${pin.source.path}`);

  // The newest migration that defines sa_cad_accept_cla accepts exactly this text.
  const migrations = readdirSync(new URL('supabase/migrations/', appRoot)).sort()
    .map((name) => read('supabase/migrations/' + name).toString())
    .filter((sql) => sql.includes('function public.sa_cad_accept_cla('));
  assert(migrations.length, 'no migration defines sa_cad_accept_cla');
  const accepted = migrations.at(-1).match(/current_sha256 constant text := '([0-9a-f]{64})'/);
  assert.equal(accepted?.[1], pin.sha256);

  // The text is the agreement and its signature block, as Arrow publishes it.
  const words = text.toString();
  assert.match(words, /^# Arrow Air Contributor License Agreement\n/);
  assert.match(words, /revoke the patent license stated in Section 2\.ii/);
  assert.match(words, /Accepted and agreed to by Contributor or its authorized representative, as evidenced by their electronic acceptance/);
  assert.match(words, /Print Entity Name and Title:/);
});

test('CLA list: asks by exact GitHub login, remembers a signature for 10 minutes and a refusal only briefly', async () => {
  let time = 0;
  const asked = [];
  let answer = { isContributor: false };
  const status = claList({
    now: () => time,
    fetchImpl: async (url, options) => {
      asked.push(url);
      assert.equal(options.redirect, 'error');
      assert(options.signal instanceof AbortSignal);
      return Response.json(answer);
    },
  });
  assert.equal(await status('Dev-1'), 'unsigned');
  assert.equal(asked[0], CLA_LIST + '?checkContributor=Dev-1');
  assert.equal(await status('Dev-1'), 'unsigned');
  assert.equal(asked.length, 1, 'a refusal is reused for a few seconds');
  time += 10_000;
  answer = { isContributor: true };
  assert.equal(await status('Dev-1'), 'signed', 'they signed: asked again after 10 seconds');
  time += 9 * 60_000;
  assert.equal(await status('Dev-1'), 'signed');
  assert.equal(asked.length, 2);
  time += 60_000;
  await status('Dev-1');
  assert.equal(asked.length, 3, 'a signature is asked again after 10 minutes');
  // Another spelling is another login: the list is case-sensitive, like cla-bot.
  await status('dev-1');
  assert.equal(asked.at(-1), CLA_LIST + '?checkContributor=dev-1');
});

test('CLA list: no answer, an error or an unclear answer is "unavailable", never cached and never "unsigned"', async () => {
  const replies = [
    () => { throw Error('offline'); },
    () => new Response('busy', { status: 503 }),
    () => Response.json({ error: 'checkContributor querystring parameter missing', success: false }),
    () => new Response('<html>', { status: 200 }),
    () => Response.json({ isContributor: 'yes' }),
  ];
  let calls = 0;
  let reply = replies[0];
  const status = claList({ fetchImpl: async () => { calls++; return reply(); } });
  for (reply of replies) assert.equal(await status('dev'), 'unavailable');
  assert.equal(calls, replies.length);
  // Not a GitHub login: nothing is sent.
  for (const login of ['', 'a b', '-dev', 'x'.repeat(40), 'dev?x=1', null]) assert.equal(await status(login), 'unavailable');
  assert.equal(calls, replies.length);
});

test('CLA list: one request for simultaneous questions about the same login', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const status = claList({ fetchImpl: async () => { calls++; await gate; return Response.json({ isContributor: true }); } });
  const answers = Promise.all([status('dev'), status('dev'), status('dev')]);
  release();
  assert.deepEqual(await answers, ['signed', 'signed', 'signed']);
  assert.equal(calls, 1);
});
