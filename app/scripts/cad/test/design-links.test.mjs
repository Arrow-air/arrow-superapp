// Linked sketches (design-links.mjs) on real SolidCraft drafts of Caribou's Mounts and guides: the
// pilot's cable-path cut sketched on a face with the face's edges projected (as New Sketch on a
// face makes it by default), and the same draft after Break Link. The finder is the checker's own
// rule: sectionRefs refuses exactly the documents it finds links in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { findLinks, linkedSketches } from '../design-links.mjs';
import { sectionRefs } from '../lib.mjs';

const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const base = fixture('mounts-and-guides.json'), linked = fixture('mounts-cut-linked.json');
const unlinked = fixture('mounts-cut-unlinked.json');
const published = ['frame.json', 'mounts-and-guides.json', 'mounts-edit-all.json', 'mounts-independent.json', 'mounts-cut-unlinked.json'];
const variant = (text, change) => { const doc = JSON.parse(text); change(doc); return doc; };
const refused = doc => {
  try { sectionRefs(doc); return false; }
  catch (e) { if (/design links are not supported/.test(e.message)) return true; throw e; }
};

test('the fixtures: a face sketch with its edges projected, then the same draft after Break Link', () => {
  const sketch = JSON.parse(linked).features[1], plain = JSON.parse(unlinked).features[1];
  assert.equal(sketch.type, 'sketch');
  assert.equal(sketch.plane.type, 'face');
  assert.deepEqual(sketch.sketch.links.map(l => [l.id, l.auto_face]), [['j1', true]]);
  assert(sketch.sketch.curves.filter(c => c.link === 'j1').length >= 10);
  // Break Link keeps every line where it was: the same curves and the rectangle's dimensions-free corners.
  assert.equal(plain.plane.type, 'face');
  assert.equal(plain.sketch.links, undefined);
  assert.deepEqual(plain.sketch.curves.map(c => c.id), sketch.sketch.curves.map(c => c.id));
  assert.deepEqual(plain.sketch.points.map(p => p.pos), sketch.sketch.points.map(p => p.pos));
  assert.equal(JSON.stringify(plain).includes('"link"'), false);
});

test('Review draft finds the linked sketch by id and name; published and converted sections have none', () => {
  assert.deepEqual(linkedSketches(linked), { sketches: [{ id: 45, name: 'Cable path opening sketch' }], other: 0 });
  assert.equal(findLinks(JSON.parse(linked))[0].path, 'features[1].sketch.links');
  for (const name of published) assert.deepEqual(linkedSketches(fixture(name)), { sketches: [], other: 0 }, name);
});

test('the checker refuses exactly what the finder finds', () => {
  const cases = [
    ...published.map(name => [name, JSON.parse(fixture(name)), false]),
    ['projected face edges', JSON.parse(linked), true],
    ['a curve still marked as projected', variant(unlinked, d => { d.features[1].sketch.curves[0].link = 'j1'; }), true],
    ['a link list without curves', variant(unlinked, d => { d.features[1].sketch.links = [{ id: 'j1' }]; }), true],
    ['an empty link list', variant(unlinked, d => { d.features[1].sketch.links = []; }), false],
    ['an empty curve link', variant(unlinked, d => { d.features[1].sketch.curves[0].link = null; }), false],
    ['a design link', variant(base, d => { d.links = { side: '../power.sc' }; }), true],
    ['a placement linked to a file', variant(base, d => { d.occurrences[0].link = { path: '../x.sc' }; }), true],
    ['a linked flag on a later feature', variant(unlinked, d => { d.features[2].linked = true; }), true],
    ['a body called link', variant(base, d => { d.body_components.link = d.body_components[Object.keys(d.body_components)[0]]; }), false],
  ];
  for (const [name, doc, expected] of cases) {
    assert.equal(findLinks(doc).length > 0, expected, name);
    assert.equal(refused(doc), expected, name);
  }
});

test('sketch links convert; links anywhere else are counted, not offered', () => {
  const two = variant(linked, d => {
    d.features.push({ ...d.features[1], id: 47, name: 'Second sketch' });
  });
  assert.deepEqual(linkedSketches(two).sketches.map(s => s.id), [45, 47]);
  const outside = variant(linked, d => { d.features[2].linked = true; d.links = ['../power.sc']; });
  assert.deepEqual(linkedSketches(outside), { sketches: [{ id: 45, name: 'Cable path opening sketch' }], other: 2 });
  // A sketch feature without an integer id can't be named to the editor.
  assert.deepEqual(linkedSketches(variant(linked, d => { d.features[1].id = '45'; })), { sketches: [], other: 33 });
});

test('the finder is bounded like the checker and ignores what is not a design', () => {
  for (const doc of [null, 'text', [], 7, {}]) assert.deepEqual(findLinks(doc), []);
  let deep = { links: ['x'] };
  for (let i = 0; i < 300; i++) deep = { next: deep };
  assert.deepEqual(findLinks({ features: [], params: [], deep }), []);
});
