import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {sections} from '../../../src/modules/cad/assembly.ts';
import {nativeKeys, releases, releaseSections} from '../../../src/modules/cad/releases.ts';
import {aircraftParts, aircraftSections, aircraftView, defaultShown, hiddenOccurrences, inRelease, sessionShown, shownParts,
  validShown} from '../../../src/modules/cad/aircraftView.ts';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
// The bridge's own tables and section check, as it runs them: each release's sections and PCB detail
// by body count.
const tables = () => {
  const start = bridge.indexOf('const aircraftViews='), end = bridge.indexOf('async function showSections');
  assert.ok(start > 0 && end > start, 'bridge.html has no aircraft tables');
  const {views, sectionList} = runInNewContext(bridge.slice(start, end) + ';({views:aircraftViews,sectionList})', {Map, Set});
  // Plain objects of this realm, for deepEqual.
  return {views: new Map(JSON.parse(JSON.stringify([...views]))), sectionList};
};
// The native sections the bridge opens one at a time ('native'): key -> timeline name.
const nativeNames = () => JSON.parse(/const expected=(\{[^}]*\});/.exec(bridge)[1]);
// The 18 Dec release (nine sections). The 17 Dec one, with section 10, Longshot, was dropped on 18 Dec.
const NEW = '59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa';
const DEC17 = '7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d';

test('the bridge and the app name the same placements of each release', () => {
  const {views} = tables();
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
  // Every section of any release, as the app lists them; the bridge opens exactly their native ones.
  assert.deepEqual(aircraftSections.map(s => s.key), sections.map(s => s.key));
  assert.deepEqual(Object.keys(nativeNames()), nativeKeys);
});

test('every part is in one section; the parts shown add up', () => {
  assert.deepEqual(releases.map(r => r.hash), [NEW]);
  const all = aircraftView(NEW).sections.map(s => s.key);
  // Hidden PCB components: Power 14,526 of 14,556, Avionics 2,558 of 2,818.
  assert.equal(shownParts(all, NEW) + 14526 + 2558, aircraftParts(NEW));
  assert.equal(shownParts([], NEW), 0);
  assert.equal(aircraftParts(NEW), 21822);
  assert.equal(aircraftParts(), 21822, 'the newest release by default');
  // The releases dropped on 18 Dec (16 Dec; 17 Dec, with Longshot) are no views of their own: the
  // newest one stands in.
  for (const old of ['d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819', DEC17])
    assert.equal(aircraftView(old), aircraftView(NEW), old);
});

test("#70's working copy is one of the choices: every section but Fasteners, PCB detail hidden", () => {
  // The six CBC systems (one definition since 18 Dec): two PCBs each, then Avionics' four.
  const before = [[591,670,671,672,673,674],[591,670,671,672,673,685],[591,670,671,672,974,674],[591,670,671,672,974,685],
    [591,670,671,672,975,674],[591,670,671,672,975,685],[591,670,671,672,976,674],[591,670,671,672,976,685],
    [591,670,671,672,977,674],[591,670,671,672,977,685],[591,670,671,672,978,674],[591,670,671,672,978,685],
    [2522,3686,3687,3688,3689],[2522,3686,3687,3688,3693],[2522,3686,3687,3688,4477],[2522,3686,3687,3688,4950,4951],[6627]];
  const shown = validShown(sections.map(s => s.key).filter(k => k !== 'fasteners'));
  assert.deepEqual(hiddenOccurrences(shown, NEW).sort(), before.sort());
  assert.equal(shownParts(shown, NEW), 21822 - 1270 - 14526 - 2558);
});

test('the editor opens with the light sections; the rest stay hidden as whole placements', () => {
  for (const release of [NEW, undefined]) {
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
  assert.deepEqual(validShown(['sensors', 'frame'], NEW), ['frame', 'sensors']);
  for (const bad of [null, 'frame', ['frame', 'frame'], ['Frame'], ['frame', 1], ['../x'], Array(10).fill('frame')])
    assert.throws(() => validShown(bad), /Choose sections/);
  assert.deepEqual(inRelease(['frame', 'power'], NEW), ['frame', 'power']);
});

test('section 10, Longshot, went with the 17 Dec release: no section to show, here or in the bridge', () => {
  const {views, sectionList} = tables();
  assert.ok(!views.has(22678), 'no view of the 22,678-body aircraft');
  assert.ok(!sections.some(s => s.key === 'longshot'));
  for (const release of [undefined, NEW, DEC17])
    assert.throws(() => validShown(['frame', 'longshot'], release), /Choose sections/);
  assert.throws(() => sectionList(['frame', 'longshot']), /Choose sections/);
  assert.deepEqual(sectionList(['frame', 'power']), ['frame', 'power']);
  assert.ok(!Object.hasOwn(nativeNames(), 'longshot'), 'the bridge opens no Longshot section');
  assert.deepEqual(inRelease(['frame', 'power', 'longshot'], NEW), ['frame', 'power']);
  // A tab's choice saved before 18 Dec that names Longshot: the default sections instead.
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {configurable: true, value: {getItem: () => '["frame","power","longshot"]'}});
  try {
    assert.deepEqual(sessionShown(), defaultShown());
  } finally {
    if (saved) Object.defineProperty(globalThis, 'sessionStorage', saved);
    else delete globalThis.sessionStorage;
  }
});
