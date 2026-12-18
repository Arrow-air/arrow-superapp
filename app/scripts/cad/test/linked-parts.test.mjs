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
const newPart = fixture('mounts-new-part.json'), moreParts = fixture('mounts-more-parts.json');
const none = { added: 0, parts: [], moved: [], placed: [], unlocked: [], joints: [] };
const counts = p => [p.total, p.changed, p.unchanged];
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
  assert.deepEqual(guide.placements[3].path, [2, 21, 26]);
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
  const lb = names.find(n => n.endsWith('[BatGuide_LB_P])'));
  const at = locate(m, lb, names);
  assert.equal(at.definition.part, 'ST-MOUNT-004');
  assert.equal(at.placement.instance, 'BatGuide_LB_P');
  assert.equal(locate(m, 'ST-MOUNT-004-BatGuide_v4_B [ST-MOUNT-004-BatGuide_v4_B]', names).placement.instance, 'BatGuide_RB_N');
  assert.equal(namesOf(m, at.definition, names).length, 6);
  // The three-body adapter: highlight all 18 bodies of its six placements.
  const f = readSection(frame), fn = shown.frame.names;
  const adapter = locate(f, fn.find(n => n.startsWith('ST-ADAPT-003-60mm_Folding_Arm_Adapter [60mm_folding_adapter_1-2] (')), fn);
  assert.equal(adapter.definition.placements.length, 6);
  assert.equal(namesOf(f, adapter.definition, fn).length, 18);
  assert.equal(locate(m, 'Not in this section', names), undefined);
  // Without the other names the plain one cannot be placed: say nothing rather than guess.
  assert.equal(locate(m, 'ST-MOUNT-004-BatGuide_v4_B [ST-MOUNT-004-BatGuide_v4_B]', []), undefined);
});

test('acceptance: Edit all changes 6 of 20 placements, an independent guide 1 of 20', () => {
  assert.deepEqual(placementChanges(mounts, editAll), { ...none,
    total: 20, changed: 6, unchanged: 14,
    shared: [{ component: 22, part: 'ST-MOUNT-004', title: 'BatGuide_v4_B', placements: 6 }], independent: [] });
  assert.deepEqual(placementChanges(mounts, independent), { ...none,
    total: 20, changed: 1, unchanged: 19, shared: [],
    independent: [{ component: 40, part: 'ST-MOUNT-004', title: 'BatGuide_v4_B', instance: 'BatGuide_LB_P' }] });
  // Made independent and not edited yet: that placement still changed (it has its own definition).
  const doc = JSON.parse(independent);
  doc.features = doc.features.filter(f => f.type !== 'scale');
  assert.equal(placementChanges(mounts, JSON.stringify(doc)).changed, 1);
  // Both: one guide made independent, then the other five edited together.
  doc.features.push({ ...JSON.parse(editAll).features.at(-1), id: 99 });
  assert.deepEqual(counts(placementChanges(mounts, JSON.stringify(doc))), [20, 6, 14]);
  assert.equal(placementChanges(mounts, mounts).changed, 0);
});

test('counts the bodies an edit names, else the whole definition', () => {
  const doc = JSON.parse(frame);
  const add = feature => JSON.stringify({ ...doc, features: [...doc.features, { id: 999, suppressed: false, ...feature }] });
  const one = add({ type: 'scale', component: 23, bodies: ['ST-ADAPT-003-60mm_Folding_Arm_Adapter [60mm_folding_adapter_1-2]'], factor: '1.01' });
  assert.deepEqual(counts(placementChanges(frame, one)), [63, 6, 57]);
  assert.equal(placementChanges(frame, add({ type: 'fillet', component: 23 })).changed, 18);
  // A body named at one placement still edits the shared definition.
  const clamp = add({ type: 'scale', component: 45, bodies: [shown.frame.names.find(n => n.startsWith('ST-CLAMP-001-60mm_Tube_Clamp ('))] });
  assert.deepEqual(placementChanges(frame, clamp).shared, [{ component: 45, part: 'ST-CLAMP-001', title: '60mm_Tube_Clamp', placements: 18 }]);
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

test('new parts, moves, added placements, unlocked groups and joints (SolidCraft 0.67.0 drafts)', () => {
  // A 40 x 20 x 3 mm plate as a new part, and the LF_N battery guide moved 5 mm after Unlock Contents.
  assert.deepEqual(placementChanges(mounts, newPart), {
    total: 21, changed: 1, added: 1, unchanged: 19, shared: [], independent: [],
    parts: [{ component: 40, name: 'ST-MOUNT-006-Bay_Plate', part: 'ST-MOUNT-006', title: 'Bay_Plate', bodies: 1, placements: 1 }],
    moved: [{ occurrence: 14, part: 'ST-MOUNT-003', title: 'BatGuide_v4_A', instance: 'BatGuide_LF_N',
      translation: [5, 0, 0], distance: 5, rotation: 0 }],
    placed: [], unlocked: [{ id: 39, name: '06_Mounts_and_guides' }], joints: [] });
  // The plate turned, a part inside it, a 7th battery guide and a joint: three bodies added.
  const more = placementChanges(mounts, moreParts);
  assert.deepEqual(counts(more), [23, 0, 20]);
  assert.equal(more.added, 3);
  assert.deepEqual(more.parts.map(p => [p.name, p.bodies, p.placements]), [['ST-MOUNT-006-Bay_Plate', 1, 1], ['Bay plate boss', 1, 1]]);
  assert.deepEqual(more.placed, [{ occurrence: 48, component: 22, part: 'ST-MOUNT-004', title: 'BatGuide_v4_B',
    instance: 'ST-MOUNT-004-BatGuide_v4_B', placements: 7 }]);
  assert.deepEqual(more.joints, [{ id: 49, name: 'Rigid Group 41:23', kind: 'rigid' }]);
  assert.deepEqual(more.moved, []);
  // A turn: the guide a quarter turn about z, where it is.
  const turned = JSON.parse(newPart);
  turned.occurrences.find(o => o.id === 14).transform = [[0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 1, 0], [0, -780, 0, 1]];
  const [m] = placementChanges(mounts, JSON.stringify(turned)).moved;
  assert.deepEqual([m.translation, m.distance, Math.round(m.rotation * 1e9) / 1e9], [[0, 0, 0], 0, 90]);
  // An edit to a new part placed twice doesn't ask about "all placements": nobody else's part changes.
  const twice = JSON.parse(newPart);
  twice.occurrences.push({ ...twice.occurrences.find(o => o.id === 41), id: 44, name: 'ST-MOUNT-006-Bay_Plate:2' });
  twice.features.push({ id: 45, type: 'fillet', component: 40, suppressed: false });
  assert.deepEqual(placementChanges(mounts, JSON.stringify(twice)).shared, []);
});

test('the PR summary lists new parts, moves, added placements, unlocked groups and joints', () => {
  const at = { path: 'pt1.5/cad/solidcraft/mounts-and-guides.json', base: 'a'.repeat(40) };
  const one = markdown(summarize(mounts, newPart), at);
  assert.match(one, /\*\*1 new part · 1 moved · 2 added · 4 settings\*\*/);
  assert.match(one, /\*\*Placements:\*\* 1 changed · 1 added · 19 unchanged \(21 placed bodies\)/);
  assert.match(one, /New parts:\n- `ST-MOUNT-006 Bay_Plate` · 1 body · placed once/);
  assert.match(one, /Moved:\n- `ST-MOUNT-003 BatGuide_v4_A` at `BatGuide_LF_N` · 5 mm \(\+5, 0, 0\)\n/);
  assert.match(one, /Unlocked \(Unlock Contents: these parts are no longer held together\):\n- `06_Mounts_and_guides`/);
  // The layout's own lines explain the components, placements and assembly.
  assert(summarize(mounts, newPart).meta.every(m => !['assembly', 'components', 'occurrences'].includes(m.label)));
  const more = markdown(summarize(mounts, moreParts), at);
  assert.match(more, /Added placements:\n- `ST-MOUNT-004 BatGuide_v4_B` at `ST-MOUNT-004-BatGuide_v4_B` · now in 7 places/);
  assert.match(more, /New joints:\n- `Rigid Group 41:23` \(rigid\)/);
  assert.match(more, /- `Bay plate boss` · 1 body · placed once/);
});
