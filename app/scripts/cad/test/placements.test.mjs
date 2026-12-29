// The layout rule behind publishing (rebuild.mjs), the desktop import and the checker
// (check/verify.py): imported parts stay as they are; new parts, placements, moves and placements
// made independent the way the editor makes them are accepted, and nothing else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { IDENTITY, LAYOUT, equal, layoutChanges, rigid } from '../placements.mjs';
import { rebuildGate } from '../rebuild.mjs';
import { sameGeometry } from '../lib.mjs';
import { pin } from '../solidcraft.mjs';

const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const source = fixture('mounts-and-guides.json');
const base = JSON.parse(source);
const { cases } = JSON.parse(fixture('layout-cases.json'));
const KINDS = ['independent', 'parts', 'placements', 'moved', 'unlocked', 'joints'];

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

// What every draft gets before its rebuild, as rebuild.mjs runs it: no new geometry references or
// links (lib.mjs), the same import, then the layout rule.
function compare(text) {
  sameGeometry(source, text);
  const doc = JSON.parse(text);
  if (!isDeepStrictEqual(base.features[0], doc.features[0])) throw Error('Original import changed.');
  return layoutChanges(base, doc);
}

for (const c of cases) test('layout: ' + c.name, () => {
  const text = JSON.stringify(patch(JSON.parse(fixture(c.from)), c.ops));
  if (c.expect === 'reject') assert.throws(() => compare(text), e => e.message.includes(c.message ?? ''));
  else assert.deepEqual(compare(text), Object.fromEntries(KINDS.map(k => [k, c.expect[k] ?? []])));
});

// Exercise the layout rule directly across save versions, even before a CLI pin accepts
// that version. The ordinary comparison and publishing tests still enforce the format gate.
const copies = JSON.parse(fixture('copy-cases.json'));
for (const c of copies.cases) test('copy: ' + c.name, () => {
  const apply = (name, ops) => patch(JSON.parse(fixture(name)),
    structuredClone(ops.flatMap(op => typeof op === 'string' ? copies.patches[op] : [op])));
  const before = apply('mounts-and-guides.json', c.both ?? []);
  const draft = apply('mounts-independent.json', [...copies.start, ...(c.both ?? []), ...c.draft]);
  if (c.reject) assert.throws(() => layoutChanges(before, draft), e => e.message.startsWith(c.reject));
  else assert.deepEqual(layoutChanges(before, draft),
    { independent: [[26, 40]], parts: [], placements: [], moved: c.moved ?? [], unlocked: [], joints: [] });
});

test('JSON equality ignores key order and the sign of zero, like Python', () => {
  assert(equal({ a: [0, { b: 1 }] }, { a: [-0, { b: 1.0 }] }));
  assert(equal({ a: 1, b: 2 }, { b: 2, a: 1 }));
  assert(!equal({ a: 1 }, { a: 1, b: undefined }));
  assert(!equal([1, 2], { 0: 1, 1: 2 }));
  assert(!equal(null, {}) && !equal(true, 1) && !equal('1', 1));
});

test('rigid placements: a move and a turn, never a mirror, scale or shear', () => {
  assert(rigid(IDENTITY) && rigid([[0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 1, 0], [10, 20, 30, 1]]));
  for (const t of [[[-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], [[2, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]],
    [[true, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], IDENTITY.slice(0, 3), null])
    assert(!rigid(t), JSON.stringify(t));
});

test('at most 64 new parts and 256 new placements', () => {
  const parts = (n, places = 1) => {
    const doc = JSON.parse(fixture('mounts-new-part.json'));
    let next = doc.next_id;
    for (let k = 0; k < n; k++) {
      const part = next++;
      doc.components.push({ id: part, identification_color_index: 0, name: 'Part ' + k, parent: 1 });
      for (let p = 0; p < places; p++)
        doc.occurrences.push({ component: part, grounded: false, id: next++, name: `Part ${k}:${p + 1}`, parent: 1, transform: IDENTITY });
    }
    doc.next_id = next;
    return doc;
  };
  assert.equal(layoutChanges(base, parts(63)).parts.length, 64);
  assert.throws(() => layoutChanges(base, parts(64)), /At most 64 new parts/);
  assert.equal(layoutChanges(base, parts(51, 5)).placements.length, 256);
  assert.throws(() => layoutChanges(base, parts(52, 5)), /256 new placements/);
});

test('publishing accepts new parts, moves and an independent placement, and still refuses a deleted one', async () => {
  const sha = 'a'.repeat(40);
  const gate = rebuildGate({ token: 't', now: () => 0,
    read: async method => method === 'list' ? { base_sha: sha } : { sha, document: source },
    fetchImpl: async (url, opt) => Response.json({ version: pin.version, section: 'mounts-and-guides', bodies: 21,
      features: JSON.parse(opt.body).features.length, warnings: 1, volume_mm3: 42,
      sha256: createHash('sha256').update(opt.body).digest('hex') }) });
  for (const name of ['mounts-independent.json', 'mounts-new-part.json', 'mounts-more-parts.json']) {
    const r = await gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: fixture(name) });
    assert.equal(r.bodies, 21, name);
  }
  const independent = fixture('mounts-independent.json');
  // The body transfer (feature 43) moved: no longer an unmoved copy.
  const moved = JSON.stringify(patch(JSON.parse(independent), [['set', ['features', { id: 43 }, 'transform', 3, 1], -779.0]]));
  await assert.rejects(gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: moved }));
  const dropped = JSON.stringify({ ...base, occurrences: base.occurrences.slice(1) });
  await assert.rejects(gate.check('a', { project: 'caribou', name: 'mounts-and-guides', base_sha: sha, document: dropped }),
    new RegExp(LAYOUT.slice(0, 40)));
});
