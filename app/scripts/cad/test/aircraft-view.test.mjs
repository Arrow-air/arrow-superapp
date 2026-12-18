import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {sections} from '../../../src/modules/cad/assembly.ts';
import {releases, releaseSections} from '../../../src/modules/cad/releases.ts';
import {aircraftParts, aircraftSections, aircraftView, defaultShown, hiddenOccurrences, inRelease, shownParts, validShown}
  from '../../../src/modules/cad/aircraftView.ts';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
// The bridge's own tables, as it runs them: each release's sections and PCB detail by body count.
const tables = () => {
  const start = bridge.indexOf('const nineSections='), end = bridge.indexOf('function sectionList');
  assert.ok(start > 0 && end > start, 'bridge.html has no aircraft tables');
  const views = runInNewContext(bridge.slice(start, end) + ';aircraftViews', {Map, Set});
  // Plain objects of this realm, for deepEqual.
  return new Map(JSON.parse(JSON.stringify([...views])));
};
// The 17 Dec release (ten sections) and the 18 Dec one without Longshot (nine).
const OLD = '7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d';
const NEW = '59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa';

test('the bridge and the app name the same placements of each release', () => {
  const views = tables();
  assert.deepEqual([...views.keys()].sort(), releases.map(r => r.parts).sort());
  for (const release of releases) {
    const view = aircraftView(release.hash), placed = views.get(release.parts);
    assert.equal(view.parts, release.parts, release.hash);
    assert.deepEqual(Object.keys(placed.sections), view.sections.map(s => s.key), release.hash);
    for (const s of view.sections) assert.equal(placed.sections[s.key], s.occurrence, s.key);
    assert.deepEqual(placed.detail, view.sections.flatMap(s => s.detail ?? []));
    for (const s of view.sections) for (const p of s.detail ?? []) assert.equal(p[0], s.occurrence);
    // A release's own sections: the airframe, then its native sections in file order.
    assert.deepEqual(view.sections.map(s => s.key), releaseSections(release));
  }
  // Every section of any release, as the app lists them; Longshot is the 17 Dec release's only.
  assert.deepEqual(aircraftSections.map(s => s.key), sections.map(s => s.key));
  assert.deepEqual(aircraftView(OLD).sections.map(s => s.key), [...aircraftView(NEW).sections.map(s => s.key), 'longshot']);
  for (const s of aircraftView(NEW).sections)
    assert.deepEqual(aircraftView(OLD).sections.find(o => o.key === s.key), s, 'placed the same in both');
});

test('every part is in one section; the parts shown add up', () => {
  assert.deepEqual(releases.map(r => r.hash), [OLD, NEW]);
  for (const [hash, parts] of [[OLD, 22678], [NEW, 21822]]) {
    const all = aircraftView(hash).sections.map(s => s.key);
    // Hidden PCB components: Power 14,526 of 14,556, Avionics 2,558 of 2,818.
    assert.equal(shownParts(all, hash) + 14526 + 2558, aircraftParts(hash));
    assert.equal(shownParts([], hash), 0);
    assert.equal(aircraftParts(hash), parts);
  }
  assert.equal(aircraftParts(), 21822, 'the newest release by default');
  assert.equal(aircraftParts(OLD) - aircraftParts(NEW), 856, 'the Longshot test pack');
  assert.equal(shownParts(['longshot'], OLD), 856);
  assert.equal(shownParts(['longshot'], NEW), 0);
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
  assert.deepEqual(hiddenOccurrences(shown, OLD).sort(), before.sort());
  assert.equal(shownParts(shown, OLD), 22678 - 1270 - 14526 - 2558);
  // The same choice on the 18 Dec release: Longshot isn't there to show or hide.
  assert.deepEqual(hiddenOccurrences(shown, NEW).sort(), before.sort());
  assert.equal(shownParts(shown, NEW), 21822 - 1270 - 14526 - 2558);
  // Hiding Longshot is a placement of its own in the 17 Dec release only.
  const noLongshot = shown.filter(k => k !== 'longshot');
  assert.deepEqual(hiddenOccurrences(noLongshot, OLD).sort(), [...before, [7977]].sort());
  assert.deepEqual(hiddenOccurrences(noLongshot, NEW).sort(), before.sort());
});

test('the editor opens with the light sections; the rest stay hidden as whole placements', () => {
  for (const release of [OLD, NEW, undefined]) {
    const shown = defaultShown(release);
    assert.deepEqual(shown, ['frame', 'mounts-and-guides', 'landing-gear']);
    const hidden = hiddenOccurrences(shown, release);
    for (const s of aircraftView(release).sections) {
      if (shown.includes(s.key)) assert.ok(!hidden.some(p => p.length === 1 && p[0] === s.occurrence));
      else assert.deepEqual(hidden.filter(p => p[0] === s.occurrence), [[s.occurrence]]);
    }
  }
});

test('only known sections, each once; the order is the release order', () => {
  assert.deepEqual(validShown(['sensors', 'frame']), ['frame', 'sensors']);
  for (const bad of [null, 'frame', ['frame', 'frame'], ['Frame'], ['frame', 1], ['../x'], Array(11).fill('frame')])
    assert.throws(() => validShown(bad), /Choose sections/);
  // Longshot is a section of the 17 Dec release only.
  assert.deepEqual(validShown(['longshot', 'frame']), ['frame', 'longshot']);
  assert.deepEqual(validShown(['longshot', 'frame'], OLD), ['frame', 'longshot']);
  assert.throws(() => validShown(['longshot', 'frame'], NEW), /Choose sections/);
  // A choice made on the 17 Dec release opens the 18 Dec one without it.
  assert.deepEqual(inRelease(['frame', 'power', 'longshot'], NEW), ['frame', 'power']);
  assert.deepEqual(inRelease(['frame', 'power', 'longshot'], OLD), ['frame', 'power', 'longshot']);
});
