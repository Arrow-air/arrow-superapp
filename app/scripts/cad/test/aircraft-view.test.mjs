import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sections} from '../../../src/modules/cad/assembly.ts';
import {aircraftParts, aircraftSections, defaultShown, hiddenOccurrences, shownParts, validShown}
  from '../../../src/modules/cad/aircraftView.ts';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
const literal = name => {
  const m = new RegExp('const ' + name + '=([\\[{][^;]*);').exec(bridge);
  assert.ok(m, 'bridge.html has no ' + name);
  return JSON.parse(m[1].replace(/\s+/g, '').replace(/([{,])'?([a-z-]+)'?:/g, '$1"$2":'));
};

test('the bridge and the app name the same placements of the release', () => {
  const placements = literal('aircraftSections'), detail = literal('aircraftDetail');
  assert.deepEqual(Object.keys(placements), sections.map(s => s.key));
  for (const s of aircraftSections) assert.equal(placements[s.key], s.occurrence, s.key);
  assert.deepEqual(detail, aircraftSections.flatMap(s => s.detail ?? []));
  for (const s of aircraftSections) for (const p of s.detail ?? []) assert.equal(p[0], s.occurrence);
});

test('every part is in one section; the parts shown add up', () => {
  const all = aircraftSections.map(s => s.key);
  assert.deepEqual(all, sections.map(s => s.key));
  // Hidden PCB components: Power 14,526 of 14,555, Avionics 2,558 of 2,818 (#70's working copy).
  assert.equal(shownParts(all) + 14526 + 2558, aircraftParts);
  assert.equal(shownParts([]), 0);
});

test("#70's working copy is one of the choices: every section but Fasteners, PCB detail hidden", () => {
  const before = [[591,701,702,703,704,705],[591,701,702,703,704,716],[591,701,702,703,1006,1007],[591,701,702,703,1006,1018],
    [591,701,702,703,1308,1309],[591,701,702,703,1308,1320],[591,701,702,703,1610,1611],[591,701,702,703,1610,1622],
    [591,701,702,703,1912,1913],[591,701,702,703,1912,1924],[591,701,702,703,2214,2215],[591,701,702,703,2214,2226],
    [2522,3686,3687,3688,3689],[2522,3686,3687,3688,3693],[2522,3686,3687,3688,4477],[2522,3686,3687,3688,4950,4951],[6627]];
  const shown = validShown(sections.map(s => s.key).filter(k => k !== 'fasteners'));
  assert.deepEqual(hiddenOccurrences(shown).sort(), before.sort());
  assert.equal(shownParts(shown), 4370);
});

test('the editor opens with the light sections; the rest stay hidden as whole placements', () => {
  const shown = defaultShown();
  assert.ok(shown.includes('frame'));
  const hidden = hiddenOccurrences(shown);
  for (const s of aircraftSections) {
    if (shown.includes(s.key)) assert.ok(!hidden.some(p => p.length === 1 && p[0] === s.occurrence));
    else assert.deepEqual(hidden.filter(p => p[0] === s.occurrence), [[s.occurrence]]);
  }
});

test('only known sections, each once; the order is the release order', () => {
  assert.deepEqual(validShown(['sensors', 'frame']), ['frame', 'sensors']);
  for (const bad of [null, 'frame', ['frame', 'frame'], ['Frame'], ['frame', 1], ['../x'], Array(11).fill('frame')])
    assert.throws(() => validShown(bad), /Choose sections/);
});
