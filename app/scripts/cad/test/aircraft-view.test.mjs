import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {sections} from '../../../src/modules/cad/assembly.ts';
import {releases} from '../../../src/modules/cad/releases.ts';
import {aircraftParts, aircraftSections, aircraftView, defaultShown, hiddenOccurrences, shownParts, validShown}
  from '../../../src/modules/cad/aircraftView.ts';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
// The bridge's own tables, as it runs them.
const tables = () => {
  const start = bridge.indexOf('const aircraftSections='), end = bridge.indexOf('function sectionList');
  assert.ok(start > 0 && end > start, 'bridge.html has no aircraft tables');
  const {aircraftSections: placements, aircraftDetails} =
    runInNewContext(bridge.slice(start, end) + ';({aircraftSections,aircraftDetails})', {Map});
  // Plain objects of this realm, for deepEqual.
  return {aircraftSections: JSON.parse(JSON.stringify(placements)),
    aircraftDetails: new Map(JSON.parse(JSON.stringify([...aircraftDetails])))};
};
const NEW = '7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d';

test('the bridge and the app name the same placements of each release', () => {
  const {aircraftSections: placements, aircraftDetails} = tables();
  assert.deepEqual(Object.keys(placements), sections.map(s => s.key));
  assert.deepEqual([...aircraftDetails.keys()].sort(), releases.map(r => r.parts).sort());
  for (const release of releases) {
    const view = aircraftView(release.hash);
    assert.equal(view.parts, release.parts, release.hash);
    for (const s of view.sections) assert.equal(placements[s.key], s.occurrence, s.key);
    assert.deepEqual(aircraftDetails.get(release.parts), view.sections.flatMap(s => s.detail ?? []));
    for (const s of view.sections) for (const p of s.detail ?? []) assert.equal(p[0], s.occurrence);
    assert.deepEqual(view.sections.map(s => s.key), aircraftSections.map(s => s.key));
  }
});

test('every part is in one section; the parts shown add up', () => {
  const all = aircraftSections.map(s => s.key);
  assert.deepEqual(all, sections.map(s => s.key));
  // Hidden PCB components: Power 14,526 of 14,556, Avionics 2,558 of 2,818.
  assert.deepEqual(releases.map(r => r.hash), [NEW]);
  assert.equal(shownParts(all, NEW) + 14526 + 2558, aircraftParts(NEW));
  assert.equal(shownParts([], NEW), 0);
  assert.equal(aircraftParts(NEW), 22678);
  assert.equal(aircraftParts(), 22678, 'the newest release by default');
  // The 16 Dec release (dropped 18 Dec) is no view of its own: the newest one stands in.
  assert.equal(aircraftView('d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819'), aircraftView(NEW));
});

test("#70's working copy is one of the choices: every section but Fasteners, PCB detail hidden", () => {
  // The six CBC systems (one definition since 18 Dec): two PCBs each, then Avionics' four.
  const before = [[591,670,671,672,673,674],[591,670,671,672,673,685],[591,670,671,672,974,674],[591,670,671,672,974,685],
    [591,670,671,672,975,674],[591,670,671,672,975,685],[591,670,671,672,976,674],[591,670,671,672,976,685],
    [591,670,671,672,977,674],[591,670,671,672,977,685],[591,670,671,672,978,674],[591,670,671,672,978,685],
    [2522,3686,3687,3688,3689],[2522,3686,3687,3688,3693],[2522,3686,3687,3688,4477],[2522,3686,3687,3688,4950,4951],[6627]];
  const shown = validShown(sections.map(s => s.key).filter(k => k !== 'fasteners'));
  assert.deepEqual(hiddenOccurrences(shown, NEW).sort(), before.sort());
  assert.equal(shownParts(shown, NEW), 22678 - 1270 - 14526 - 2558);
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
