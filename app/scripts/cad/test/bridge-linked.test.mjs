// The editor bridge's Make this one independent, against a stand-in SolidCraft that answers
// from Caribou main's real Mounts and guides JSON and its published body names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
const extract = (a, b) => bridge.slice(bridge.indexOf(a), bridge.indexOf(b, bridge.indexOf(a)));
const fixture = name => readFileSync(new URL('fixtures/caribou-pt15/' + name, import.meta.url), 'utf8');
const doc = JSON.parse(fixture('mounts-and-guides.json'));
const shown = JSON.parse(fixture('display-names.json'))['mounts-and-guides'].names;
const GUIDE = 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]';
const LB_P = '06_Mounts_and_guides:1/ST-MOUNT-004-BatGuide_v4_B (x6):1/ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]:1';
// The LB_P guide as occurrence.properties measured it with the CLI; the copy lands 780 mm off.
const solid = y => ({ volume_mm3: 103213.33173550946, area_mm2: 52189.378478715334,
  center_of_mass: [-210.91194514143345, y, -3.179341352071913],
  bbox: { min: [-276.0, y - 34.32279288486, -52.0], max: [-114.6, y + 20.27720711514, 35.0] },
  inertia_g_mm2: [[588133.76, -260083.47, 56177.51], [-260083.47, 2441336.65, -20085.32], [56177.51, -20085.32, 2114610.86]] });

function load({ context, original = { hash: 'x' } } = {}) {
  const calls = [];
  let revision = 1, moved = false, fixed = true;
  const app = {
    request: async method => ({ document_id: 'child', revision,
      ...(method === 'document.export' ? { text: JSON.stringify(doc) } : {}) }),
    inspect: async () => ({ bodies: shown.map(name => ({ name })) }),
    execute: async (command, params) => {
      calls.push([command, JSON.parse(JSON.stringify(params))]); // plain objects from the bridge's realm
      if (!['occurrence.properties', 'edit.checkpoint'].includes(command)) revision++;
      if (command === 'edit.checkpoint') return { checkpoint: 7 };
      if (command === 'component.create') return { component: 45, occurrence: 46 };
      if (command === 'component.copy_bodies') return { component: 45, bodies: params.bodies.map(() => GUIDE + ' (2)') };
      if (command === 'solid.move') moved = true;
      if (command === 'occurrence.properties')
        return { total: params.occurrence === 29 ? solid(-647.2772071151396) : solid(moved && fixed ? -647.2772071151396 : 132.72279288486052) };
      return {};
    },
  };
  const code = extract('const objects =', 'let port;') + extract('const column=', 'async function read(name)');
  const bridgeApi = runInNewContext(code + ';({makeIndependent,undoIndependent,set(c,o){context=c;original=o;}})',
    { crypto: webcrypto, TextEncoder, TextDecoder, Blob, app });
  bridgeApi.set(context, original);
  return { ...bridgeApi, calls, edit: () => revision++, breakFix: () => { fixed = false; } };
}
const commands = calls => calls.map(([c]) => c);

test('a placement of the shared guide becomes its own part, corrected and measured', async () => {
  const b = load();
  const r = await b.makeIndependent({ component: 22, path: [2, 21, 29] });
  assert.equal(r.name, 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]');
  assert.deepEqual(commands(b.calls), ['edit.checkpoint', 'component.create', 'component.copy_bodies', 'occurrence.properties',
    'occurrence.properties', 'component.activate', 'solid.move', 'occurrence.properties', 'selection.delete', 'component.activate']);
  assert.deepEqual(b.calls[1][1], { name: r.name, parent: 20, activate: false });
  assert.deepEqual(b.calls[2][1], { bodies: [GUIDE + ' (' + LB_P + ')'], component: 45 });
  assert.deepEqual(b.calls[3][1], { occurrence: 29, path: [2, 21, 29] });
  assert.deepEqual(b.calls[4][1], { occurrence: 46, path: [2, 21, 46] });
  // W O W^-1 for LB_P: turned 180° at y -780, STEP offset y +780. The CLI check used this move.
  const matrix = b.calls[6][1].matrix.flat().map(v => v + 0);
  assert.deepEqual(matrix, [1, 0, 0, 0, 0, 1, 0, -780, 0, 0, 1, 0]);
  assert.deepEqual(b.calls[8][1], { occurrences: [29] });
  // Undo goes back to the checkpoint, only right after.
  await b.undoIndependent();
  assert.deepEqual(b.calls.at(-1), ['edit.restore_checkpoint', { checkpoint: 7 }]);
  assert.equal(JSON.stringify(r), JSON.stringify({ component: 45, occurrence: 46, name: r.name, revision: 7 }));
  await assert.rejects(b.undoIndependent(), /only right after/);
});

test('the placement with the plain body names copies those names', async () => {
  const b = load();
  await b.makeIndependent({ component: 22, path: [2, 21, 23] });
  assert.deepEqual(b.calls[2][1].bodies, [GUIDE]);
});

test('nothing runs for a placement that is not in the section, or a part placed once', async () => {
  for (const [args, message] of [
    [{ component: 22, path: [2, 21, 13] }, /not in this section/],
    [{ component: 5, path: [2, 4, 6] }, /one place only/],
    [{ component: 20, path: [2, 21] }, /its own bodies/],
    [{ component: 22, path: '2/21/29' }, /Choose one placement/],
    [{ component: 22 }, /Choose one placement/],
  ]) {
    const b = load();
    await assert.rejects(b.makeIndependent(args), message);
    assert.deepEqual(b.calls, []);
  }
  await assert.rejects(load({ original: null }).makeIndependent({ component: 22, path: [2, 21, 29] }), /published section/);
  await assert.rejects(load({ context: { viewer: true } }).makeIndependent({ component: 22, path: [2, 21, 29] }), /not a section draft/);
});

test('a copy that still does not measure like the original is undone', async () => {
  const b = load();
  b.breakFix();
  await assert.rejects(b.makeIndependent({ component: 22, path: [2, 21, 29] }), /Nothing changed/);
  assert.deepEqual(b.calls.at(-1), ['edit.restore_checkpoint', { checkpoint: 7 }]);
  assert(!commands(b.calls).includes('selection.delete'));
});

test('undo refuses after another edit', async () => {
  const b = load();
  await b.makeIndependent({ component: 22, path: [2, 21, 29] });
  b.edit();
  await assert.rejects(b.undoIndependent(), /only right after/);
  assert(!commands(b.calls).includes('edit.restore_checkpoint'));
});
