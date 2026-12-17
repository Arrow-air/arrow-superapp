// The editor bridge and linked sketches: auto-projection off when it starts and after a reset, and
// Review draft's conversion ('unlinkSketches') against a stand-in SolidCraft that answers with
// real drafts of Caribou's Mounts and guides (the pilot cut, sketched on a face with its edges
// projected, and the same draft after Break Link).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
const extract = (a, b) => bridge.slice(bridge.indexOf(a), bridge.indexOf(b, bridge.indexOf(a)));
const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const linked = fixture('mounts-cut-linked.json'), unlinked = fixture('mounts-cut-unlinked.json');
const body = (name, volume, y = 0) => ({ name, closed: true, volume_mm3: volume, area_mm2: 52189.4,
  bbox: { min: [-276, y - 34.3, -52], max: [-114.6, y + 20.3, 35] } });
const bodies = [body('guide', 100106.086), body('guide (RM_N)', 100106.086, -780), body('clip', 3706.45)];

function load({ context, original = { hash: 'x' }, text = linked, after = bodies, failing, breaks = true, refuse } = {}) {
  const calls = [], warnings = [];
  let revision = 1, current = text;
  const app = {
    request: async method => ({ document_id: 'child', revision, ...(method === 'document.export' ? { text: current } : {}) }),
    execute: async (command, params) => {
      calls.push([command, JSON.parse(JSON.stringify(params))]); // plain objects from the bridge's realm
      if (command === refuse) throw Error('SolidCraft refused ' + command);
      switch (command) {
        case 'inspect.measure': return { body_count: 3, bodies: current === unlinked ? after : bodies };
        case 'edit.checkpoint': return { checkpoint: 3 };
        case 'sketch.break_link': if (breaks) current = unlinked; break;
        case 'sketch.finish': revision++; return failing ? { failing } : { sketch: params.sketch };
        case 'edit.restore_checkpoint': current = text; break;
        case 'sketch.auto_project': return { auto_project: params.value };
      }
      revision++;
      return {};
    },
  };
  const code = extract('const objects =', 'let port;') + extract('const column=', 'async function read(name)');
  const api = runInNewContext(code + ';({unlinkSketches,projectionOff,set(c,o){context=c;original=o;}})',
    { crypto: webcrypto, TextEncoder, TextDecoder, Blob, app, console: { warn: (...a) => warnings.push(a.join(' ')) } });
  api.set(context, original);
  return { ...api, app, calls, warnings };
}
const commands = calls => calls.map(([c]) => c);

test('Review draft\'s conversion breaks the links of exactly the named sketch, from the section\'s own export', async () => {
  const b = load();
  const r = await b.unlinkSketches({ sketches: [45] });
  assert.deepEqual(commands(b.calls), ['inspect.measure', 'edit.checkpoint', 'sketch.edit', 'sketch.break_link', 'sketch.finish', 'inspect.measure']);
  assert.deepEqual(b.calls[2][1], { sketch: 45 });
  assert.deepEqual(b.calls[3][1], { link: 'j1' }); // the link id comes from the export, never from the app
  assert.deepEqual({ ...r, sketches: [...r.sketches] }, { sketches: [45], revision: 4 });
});

test('nothing runs for sketches this section does not have linked, or outside the section', async () => {
  for (const [args, message] of [
    [undefined, /Choose the linked sketches/], [{}, /Choose the linked sketches/], [{ sketches: 45 }, /Choose the linked sketches/],
    [{ sketches: [] }, /Choose the linked sketches/], [{ sketches: [45, 45] }, /Choose the linked sketches/],
    [{ sketches: ['45'] }, /Choose the linked sketches/], [{ sketches: [4.5] }, /Choose the linked sketches/],
    [{ sketches: Array.from({ length: 65 }, (_, i) => i) }, /Choose the linked sketches/],
    [{ sketches: [46] }, /not linked in this section/],  // the cut, not a sketch
    [{ sketches: [1] }, /not linked in this section/],   // the import
    [{ sketches: [999] }, /not linked in this section/],
    [{ sketches: [45, 999] }, /not linked in this section/],
  ]) {
    const b = load();
    await assert.rejects(b.unlinkSketches(args), message);
    assert.deepEqual(b.calls, [], JSON.stringify(args));
  }
  const plain = load({ text: unlinked });
  await assert.rejects(plain.unlinkSketches({ sketches: [45] }), /not linked in this section/);
  await assert.rejects(load({ original: null }).unlinkSketches({ sketches: [45] }), /published section/);
  await assert.rejects(load({ context: { viewer: true } }).unlinkSketches({ sketches: [45] }), /not a section draft/);
  const elsewhere = load({ context: { child: 'another', label: 'Mounts and guides' } });
  await assert.rejects(elsewhere.unlinkSketches({ sketches: [45] }), /Return to Mounts and guides/);
  assert.deepEqual(plain.calls, []);
});

test('a conversion that would change a body is undone, and says so', async () => {
  const b = load({ after: [body('guide', 100106.086), body('guide (RM_N)', 100106.5, -780), body('clip', 3706.45)] });
  await assert.rejects(b.unlinkSketches({ sketches: [45] }), /would have changed the model, so nothing changed/);
  assert.deepEqual(b.calls.at(-1), ['edit.restore_checkpoint', { checkpoint: 3 }]);
  for (const after of [bodies.slice(1), [...bodies, body('chip', 1)], [body('guide', 100106.086), body('guide (RM_N)', 100106.086, -779), bodies[2]],
    [{ ...bodies[0], closed: false }, ...bodies.slice(1)], [body('guide', 100106.086), body('guide (LM_P)', 100106.086, -780), bodies[2]]]) {
    const c = load({ after });
    await assert.rejects(c.unlinkSketches({ sketches: [45] }), /would have changed the model/);
    assert.equal(commands(c.calls).at(-1), 'edit.restore_checkpoint');
  }
  const failing = load({ failing: [{ feature: 46, name: 'Cable path opening' }] });
  await assert.rejects(failing.unlinkSketches({ sketches: [45] }), /would have changed the model/);
  assert.equal(commands(failing.calls).at(-1), 'edit.restore_checkpoint');
});

test('links SolidCraft leaves behind, or a refused step, are undone too', async () => {
  const kept = load({ breaks: false });
  await assert.rejects(kept.unlinkSketches({ sketches: [45] }), /Could not convert the linked sketches. Nothing changed./);
  assert.deepEqual(kept.calls.at(-1), ['edit.restore_checkpoint', { checkpoint: 3 }]);
  // A Break Link that fails leaves the sketch open: cancel it before going back to the checkpoint.
  const refused = load({ refuse: 'sketch.break_link' });
  await assert.rejects(refused.unlinkSketches({ sketches: [45] }), /Nothing changed/);
  assert.deepEqual(commands(refused.calls).slice(-3), ['sketch.break_link', 'sketch.cancel', 'edit.restore_checkpoint']);
  const unopened = load({ refuse: 'sketch.edit' });
  await assert.rejects(unopened.unlinkSketches({ sketches: [45] }), /Nothing changed/);
  assert.deepEqual(commands(unopened.calls).slice(-2), ['sketch.cancel', 'edit.restore_checkpoint']);
});

test('new sketches on a face start without its edges; an editor that can\'t turn it off says so and works on', async () => {
  const b = load();
  assert.equal(await b.projectionOff(b.app), true);
  assert.deepEqual(b.calls, [['sketch.auto_project', { value: false }]]);
  assert.deepEqual(b.warnings, []);
  for (const reply of [async () => ({ auto_project: true }), async () => undefined,
    async () => { throw Error('Unknown command: sketch.auto_project'); }]) {
    const c = load();
    c.app.execute = reply;
    assert.equal(await c.projectionOff(c.app), false);
    assert.equal(c.warnings.length, 1);
    assert.match(c.warnings[0], /^Arrow: SolidCraft (still projects|could not stop projecting) face edges/);
  }
});

test('every SolidCraft the bridge starts or adopts gets auto-projection off', () => {
  // When it connects, after a reset, and when 'native' loads a new SolidCraft into the frame.
  assert.match(bridge, /void projectionOff\(app\);\s*parent\.postMessage\('arrow\.cad\.v1'/);
  assert.match(bridge, /const blank=await resetSession\(app\);\s*await projectionOff\(app\);/);
  const adopted = bridge.match(/\bapp=next;/g) ?? [];
  assert.ok(adopted.length >= 1);
  assert.equal((bridge.match(/\bapp=next;\s*(?:\/\/[^\n]*\n\s*)?await projectionOff\(app\);/g) ?? []).length, adopted.length);
});

test('starting over leaves one blank design with auto-projection off', async () => {
  const calls = [];
  const app = {
    request: async () => ({ document_id: 'blank', revision: 9 }),
    inspect: async () => ({ bodies: [], timeline: [] }),
    execute: async (command, params) => {
      calls.push([command, JSON.parse(JSON.stringify(params))]);
      if (command === 'document.list') return { documents: [{ document_id: 'blank', path: null, dirty: false }], active_document_id: 'blank' };
      return command === 'sketch.auto_project' ? { auto_project: params.value } : {};
    },
  };
  const code = extract('const objects =', 'let port;') + 'let independence, cached="";' + extract('let running=0', 'port.onmessage = async');
  const { startOver } = runInNewContext(code + ';({startOver})', { crypto: webcrypto, TextEncoder, TextDecoder, Blob, app, console });
  assert.deepEqual({ ...await startOver() }, { document_id: 'blank', revision: 9 });
  assert.deepEqual(calls, [['document.list', {}], ['sketch.auto_project', { value: false }]]);
});
