// Linked parts on Caribou main's real sections: where each shared definition is placed, which
// published display body is which placement, and what a draft changes (the Phase 1 acceptance:
// editing the battery guide shows 6 changed / 14 unchanged, an independent one 1 / 19).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isLinked, locate, namesOf, partNumber, placementChanges, readSection } from '../../../src/modules/cad/LinkedParts.ts';
import { pins } from '../../../src/modules/cad/QuickMesh.ts';
import { markdown, summarize } from '../../../src/modules/cad/GitSummary.ts';

const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const frame = fixture('frame.json'), mounts = fixture('mounts-and-guides.json');
const editAll = fixture('mounts-edit-all.json'), independent = fixture('mounts-independent.json');
const shown = JSON.parse(fixture('display-names.json'));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const byPart = (section, part) => [...section.definitions.values()].filter(d => d.part === part);

test('the fixtures are the published Caribou sections and their display meshes', () => {
  for (const [name, text] of [['frame', frame], ['mounts-and-guides', mounts]]) {
    const pin = pins.find(p => p.name === name);
    assert.equal(sha256(text), pin.src, name + ' is not the published source');
    assert.equal(shown[name].src, pin.src);
    assert.equal(shown[name].names.length, pin.count);
  }
});

test('shared definitions and their placements come from the section JSON', () => {
  const m = readSection(mounts);
  const linked = [...m.definitions.values()].filter(isLinked).map(d => [d.part, d.title, d.placements.length]);
  assert.deepEqual(linked.sort(), [['ST-MOUNT-003', 'BatGuide_v4_A', 6], ['ST-MOUNT-004', 'BatGuide_v4_B', 6],
    ['ST-MOUNT-005', 'Battery_Latch_Clip', 6]]);
  assert.equal([...m.definitions.values()].reduce((n, d) => n + d.placements.length * d.bodies.length, 0), 20);
  const [guide] = byPart(m, 'ST-MOUNT-004');
  assert.deepEqual(guide.placements.map(p => p.instance),
    ['BatGuide_RB_N', 'BatGuide_RM_N', 'BatGuide_RF_N', 'BatGuide_LB_P', 'BatGuide_LM_P', 'BatGuide_LF_P']);
  assert.deepEqual(guide.placements[3].path, [2, 21, 29]);
  for (const one of ['ST-MOUNT-001', 'ST-MOUNT-002']) assert.equal(isLinked(byPart(m, one)[0]), false);

  const f = readSection(frame);
  const count = part => byPart(f, part).map(d => [d.placements.length, d.bodies.length]);
  assert.deepEqual(count('ST-ADAPT-003'), [[6, 3]]);
  assert.deepEqual(count('ST-CLAMP-001'), [[18, 1]]);
  assert.deepEqual(count('ST-ADAPT-001'), [[4, 1]]); // a nested 'SOLID' under four parents
  assert.deepEqual(count('ST-PLATE-002'), [[1, 1]]);
  assert.equal([...f.definitions.values()].reduce((n, d) => n + d.placements.length * d.bodies.length, 0), 63);
  assert.equal(partNumber('ST-LG-012-RJX_Tee_40-40 [LG_Tee_Mid_R]'), 'ST-LG-012');
  assert.equal(partNumber('SOLID'), '');
});

test('every published display body is one placement of one definition', () => {
  for (const [name, text] of [['frame', frame], ['mounts-and-guides', mounts]]) {
    const section = readSection(text), names = shown[name].names, seen = new Set();
    for (const body of names) {
      const at = locate(section, body, names);
      assert(at, body);
      const key = at.definition.component + ':' + at.placement.path + ':' + at.body;
      assert(!seen.has(key), 'two bodies at ' + key);
      seen.add(key);
    }
  }
  const m = readSection(mounts), names = shown['mounts-and-guides'].names;
  const lb = names.find(n => n.endsWith('[BatGuide_LB_P]:1)'));
  const at = locate(m, lb, names);
  assert.equal(at.definition.part, 'ST-MOUNT-004');
  assert.equal(at.placement.instance, 'BatGuide_LB_P');
  assert.equal(locate(m, 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]', names).placement.instance, 'BatGuide_RB_N');
  assert.equal(namesOf(m, at.definition, names).length, 6);
  // The three-body adapter: highlight all 18 bodies of its six placements.
  const f = readSection(frame), fn = shown.frame.names;
  const adapter = locate(f, fn.find(n => n.startsWith('ST-ADAPT-003-60mm_Folding_Arm_Adapter (2) (')), fn);
  assert.equal(adapter.definition.placements.length, 6);
  assert.equal(namesOf(f, adapter.definition, fn).length, 18);
  assert.equal(locate(m, 'Not in this section', names), undefined);
  // Without the other names the plain one cannot be placed: say nothing rather than guess.
  assert.equal(locate(m, 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]', []), undefined);
});

test('acceptance: Edit all changes 6 of 20 placements, an independent guide 1 of 20', () => {
  assert.deepEqual(placementChanges(mounts, editAll), {
    total: 20, changed: 6, unchanged: 14,
    shared: [{ component: 22, part: 'ST-MOUNT-004', title: 'BatGuide_v4_B', placements: 6 }], independent: [] });
  assert.deepEqual(placementChanges(mounts, independent), {
    total: 20, changed: 1, unchanged: 19, shared: [],
    independent: [{ component: 45, part: 'ST-MOUNT-004', title: 'BatGuide_v4_B', instance: 'BatGuide_LB_P' }] });
  // Made independent and not edited yet: that placement still changed (it has its own definition).
  const doc = JSON.parse(independent);
  doc.features = doc.features.filter(f => f.type !== 'scale');
  assert.equal(placementChanges(mounts, JSON.stringify(doc)).changed, 1);
  // Both: one guide made independent, then the other five edited together.
  doc.features.push({ ...JSON.parse(editAll).features.at(-1), id: 99 });
  assert.deepEqual(Object.values(placementChanges(mounts, JSON.stringify(doc))).slice(0, 3), [20, 6, 14]);
  assert.equal(placementChanges(mounts, mounts).changed, 0);
});

test('counts the bodies an edit names, else the whole definition', () => {
  const doc = JSON.parse(frame);
  const add = feature => JSON.stringify({ ...doc, features: [...doc.features, { id: 999, suppressed: false, ...feature }] });
  const one = add({ type: 'scale', component: 29, bodies: ['ST-ADAPT-003-60mm_Folding_Arm_Adapter (2)'], factor: '1.01' });
  assert.deepEqual(Object.values(placementChanges(frame, one)).slice(0, 3), [63, 6, 57]);
  assert.equal(placementChanges(frame, add({ type: 'fillet', component: 29 })).changed, 18);
  // A body named at one placement still edits the shared definition.
  const clamp = add({ type: 'scale', component: 50, bodies: [shown.frame.names.find(n => n.startsWith('ST-CLAMP-001-60mm_Tube_Clamp ('))] });
  assert.deepEqual(placementChanges(frame, clamp).shared, [{ component: 50, part: 'ST-CLAMP-001', title: '60mm_Tube_Clamp', placements: 18 }]);
  // Not a section: no placements to count.
  const plate = JSON.stringify({ format: 'solidcraft/93', params: [], features: [] });
  assert.equal(placementChanges(plate, plate), undefined);
  assert.equal(placementChanges(null, mounts), undefined);
});

test('the PR summary counts placements and names the shared part', () => {
  const all = markdown(summarize(mounts, editAll), { path: 'pt1.5/cad/solidcraft/mounts-and-guides.json', base: 'a'.repeat(40) });
  assert.match(all, /\*\*Placements:\*\* 6 changed · 14 unchanged \(20 placed bodies\)/);
  assert.match(all, /This edit changes all 6 placements of `ST-MOUNT-004 BatGuide_v4_B`\./);
  const one = markdown(summarize(mounts, independent), { path: 'pt1.5/cad/solidcraft/mounts-and-guides.json', base: 'a'.repeat(40) });
  assert.match(one, /\*\*Placements:\*\* 1 changed · 19 unchanged/);
  assert.match(one, /Made independent: `ST-MOUNT-004 BatGuide_v4_B` at `BatGuide_LB_P`/);
  assert.doesNotMatch(one, /changes all/);
  // The independent line explains the new component, the swapped placement and the rigid group.
  assert.deepEqual(summarize(mounts, independent).meta.map(m => m.label), ['format', 'next_component_color_index', 'next_id']);
  assert(summarize(mounts, editAll).meta.every(m => !['assembly', 'components', 'occurrences'].includes(m.label)));
});
