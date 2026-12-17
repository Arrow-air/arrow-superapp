// The layout rule behind publishing (rebuild.mjs) and the checker (check/verify.py): the same
// placements, or one made independent the way the editor makes it, and nothing else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LAYOUT, equal, independentPlacements } from '../placements.mjs';
import { rebuildGate } from '../rebuild.mjs';
import { sameGeometry } from '../lib.mjs';
import { pin } from '../solidcraft.mjs';

const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const base = JSON.parse(fixture('mounts-and-guides.json'));
const { cases } = JSON.parse(fixture('layout-cases.json'));

// Apply one case's patch: a path step is a key, an index, or {id} for the list item with that id.
export function patch(doc, ops) {
  const step = (node, key) => typeof key === 'object' ? node.findIndex(x => x?.id === key.id) : key;
  const parent = (path, create = false) => {
    let node = doc;
    for (const key of path.slice(0, -1)) node = node[step(node, key)];
    const last = step(node, path.at(-1));
    assert(last !== -1 && (last in node || (create && !Array.isArray(node))), 'no ' + JSON.stringify(path));
    return [node, last];
  };
  for (const [op, path, value] of ops) {
    if (op === 'push') { parent([...path, 0])[0].push(value); continue; }
    const [node, key] = parent(path, op === 'set');
    if (op === 'set') node[key] = value;
    else if (op === 'del') Array.isArray(node) ? node.splice(key, 1) : delete node[key];
    else if (op === 'swap') { const [other, at] = parent(value); [node[key], other[at]] = [other[at], node[key]]; }
    else throw Error('unknown op ' + op);
  }
  return doc;
}

for (const c of cases) test('layout: ' + c.name, () => {
  const doc = patch(JSON.parse(fixture(c.from)), c.ops);
  if (c.expect === 'reject') assert.throws(() => independentPlacements(base, doc));
  else assert.deepEqual(independentPlacements(base, doc), c.expect);
});

test('JSON equality ignores key order and the sign of zero, like Python', () => {
  assert(equal({ a: [0, { b: 1 }] }, { a: [-0, { b: 1.0 }] }));
  assert(equal({ a: 1, b: 2 }, { b: 2, a: 1 }));
  assert(!equal({ a: 1 }, { a: 1, b: undefined }));
  assert(!equal([1, 2], { 0: 1, 1: 2 }));
  assert(!equal(null, {}));
});

test('publishing accepts an independent placement and still refuses a moved layout', async () => {
  const sha = 'a'.repeat(40), source = fixture('mounts-and-guides.json');
  const gate = rebuildGate({ token: 't', now: () => 0,
    read: async method => method === 'list' ? { base_sha: sha } : { sha, document: source },
    fetchImpl: async (url, opt) => Response.json({ version: pin.version, section: 'mounts-and-guides', bodies: 20,
      features: JSON.parse(opt.body).features.length, warnings: 1, volume_mm3: 42,
      sha256: createHash('sha256').update(opt.body).digest('hex') }) });
  const independent = fixture('mounts-independent.json');
  assert.doesNotThrow(() => sameGeometry(source, independent));
  const r = await gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: independent });
  assert.equal(r.bodies, 20);
  const moved = JSON.stringify(patch(JSON.parse(independent), [['set', ['features', { id: 48 }, 'transform', 3, 1], -779.0]]));
  await assert.rejects(gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: moved }));
  const dropped = JSON.stringify({ ...JSON.parse(source), occurrences: base.occurrences.slice(1) });
  await assert.rejects(gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: dropped }),
    new RegExp(LAYOUT.slice(0, 40)));
});
