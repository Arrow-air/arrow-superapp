import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
const first = bridge.indexOf('async function waitForAircraft(');
const last = bridge.indexOf('// The complete aircraft (', first);
assert.ok(first > 0 && last > first);
const rev = {document_id: 7, revision: 10};
const names = ['Frame', 'Landing gear'];
const op = key => ({key, cancelling: false});
const idle = {operations: [], finished: []};

function open(queue, options = {}) {
  const calls = [];
  const editor = {
    request: async (method, args) => {
      calls.push(method);
      if (method === 'document.revision') return {...rev, ...options.rev};
      assert.equal(method, 'ui.operations');
      assert.deepEqual(Object.keys(args), []);
      assert.ok(queue.length);
      return queue.shift();
    },
    inspect: async ({timeline, bodies}) => {
      calls.push('inspect');
      assert.equal(timeline, 'summary');
      assert.equal(bodies, 'names');
      if (options.replace) frame.contentWindow.solidcraft = {};
      return {bodies: [1, 2], timeline: names.map(name => ({name})), dirty: false, ...options.state};
    },
  };
  const frame = {contentWindow: {solidcraft: editor}};
  const wait = runInNewContext(bridge.slice(first, last) + ';waitForAircraft',
    {frame, setTimeout, clearTimeout, Date: options.clock ?? Date});
  const ready = wait(editor, rev, names, 2, options.until ?? Date.now() + 2000);
  return {ready, calls};
}

test('a settled aircraft opens without waiting on unrelated jobs', async () => {
  for (const progress of [idle, {operations: [op('meshing')], finished: [
    {key: 'import-check:1:1', outcome: 'done'}, {key: 'file:2', outcome: 'cancelled'}]}]) {
    const {ready, calls} = open([progress]);
    await ready;
    assert.deepEqual(calls, ['ui.operations', 'inspect', 'document.revision']);
  }
});

test('both deferred checking and a full repair bar still block readiness', async () => {
  const {ready, calls} = open([
    {...idle, operations: [op('import-check:253:6')]},
    {...idle, operations: [{...op('import-heal:253:6'), steps: {done: 2, total: 2}}]},
    idle,
  ]);
  await ready;
  assert.deepEqual(calls, ['ui.operations', 'ui.operations', 'ui.operations', 'inspect', 'document.revision']);
});

test('never report ready for unobservable, failed or cancelled imports', async () => {
  for (const progress of [{}, {operations: []}, {...idle, operations: [{}]},
    {...idle, operations: [{...op('import-heal:2:6'), cancelling: true}]},
    ...['cancelled', 'failed'].map(outcome => ({...idle, finished: [{key: 'import-check:1:2', outcome}]}))]) {
    await assert.rejects(open([progress]).ready, /progress|finish normally/);
  }
});

test('the same clean aircraft and all of its features must survive import', async () => {
  for (const options of [{replace: true}, {rev: {document_id: 5}}, {rev: {revision: 11}},
    {state: {bodies: [1]}}, {state: {dirty: true}}, {state: {timeline: []}},
    {state: {timeline: names.map(name => ({name})).reverse()}},
    {state: {timeline: names.map(name => ({name, error: 'bad feature'}))}}]) {
    await assert.rejects(open([idle], options).ready, /changed/);
  }
});

test('the original open deadline applies even to stalled or late replies', async () => {
  await assert.rejects(open([new Promise(() => {})], {until: Date.now() + 45}).ready, /in time/);
  let now = 0;
  const late = {then(resolve) { now = 2000; resolve(idle); }};
  const {ready, calls} = open([late], {clock: {now: () => now}, until: 2000});
  await assert.rejects(ready, /in time/);
  assert.deepEqual(calls, ['ui.operations']);
});
