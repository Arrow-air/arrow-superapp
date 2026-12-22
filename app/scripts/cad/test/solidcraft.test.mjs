// The SolidCraft pin (solidcraft.json), the format policy every check shares, and the pin tool
// that keeps Editor.Dockerfile and the editor bridge in step with the pin.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFormat, formatNumber, newerFormatMessage, pin, pinnedOrNewer, pinProblems } from '../solidcraft.mjs';
import { sectionRefs } from '../lib.mjs';
import { DERIVED, cachesFor, readCaches, rewrite, staleFiles } from '../solidcraft-pin.mjs';

const app = (path) => fileURLToPath(new URL('../../../' + path, import.meta.url));
const readApp = (path) => readFileSync(app(path), 'utf8');
const newer = pin.format + 1;
const [major, minor, patch] = pin.version.split('.').map(Number);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NOT_SOLIDCRAFT = ['solidcraft/0', 'solidcraft/092', 'solidcraft/', 'solidcraft/1.5', 'SolidCraft/1',
  ' solidcraft/1', 'solidcraft/1\n', 'freecad/1', 92, null, undefined, {}, ['solidcraft/1']];
// A made-up next release, whatever the pin is today (the daily upgrade changes only the pin).
const next = {
  ...pin, version: `${major}.${minor + 1}.0`, format: pin.format + 1,
  web: { ...pin.web, digest: 'sha256:' + '1'.repeat(64) },
};

test('pin: the repository pin is valid and names one stable release', () => {
  assert.deepEqual(pinProblems(pin), []);
  assert.match(pin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pin.web.image, 'ghcr.io/tangency-labs/solidcraft-web');
  assert.deepEqual(Object.keys(pin.cli).sort(), ['linux-aarch64', 'linux-x86_64', 'macos-aarch64']);
  assert.equal(new Set(Object.values(pin.cli)).size, 3);
});

test('pin: schema problems are listed', () => {
  const problems = (change) => pinProblems({ ...structuredClone(pin), ...change });
  assert.deepEqual(problems({}), []);
  assert.match(problems({ version: '0.66.0-rc.1' })[0], /stable release/);
  assert.match(problems({ format: 0 })[0], /format/);
  assert.match(problems({ format: '93' })[0], /format/);
  assert.match(problems({ web: { ...pin.web, image: 'ghcr.io/tangency-labs/solidcraft-web:0.66.0' } })[0], /without a tag/);
  assert.match(problems({ web: { ...pin.web, digest: '1'.repeat(64) } })[0], /sha256:/);
  assert.match(problems({ cli: { ...pin.cli, 'linux-x86_64': 'ABC' } })[0], /cli\.linux-x86_64/);
  assert.match(problems({ cli: { 'linux-x86_64': pin.cli['linux-x86_64'] } })[0], /cli needs exactly/);
  assert.match(pinProblems({ ...pin, extra: 1 })[0], /exactly these keys/);
  assert.match(pinProblems(null)[0], /exactly these keys/);
});

test('format policy: every format up to the pinned one is accepted', () => {
  for (let number = 1; number <= pin.format; number++) {
    assert.equal(formatNumber(`solidcraft/${number}`), number);
    assert.equal(checkFormat(`solidcraft/${number}`), number);
  }
});

test('format policy: a newer format names the file, its format and the release Arrow runs', () => {
  const message = `frame.json was saved by a newer SolidCraft (format ${newer}). Arrow runs SolidCraft ${pin.version} ` +
    `(format ${pin.format}) and updates daily. Try again after the next update, or make the change in the browser editor.`;
  assert.equal(newerFormatMessage('frame.json', newer), message);
  assert.throws(() => checkFormat(`solidcraft/${newer}`, 'frame.json'), { message });
  assert.throws(() => checkFormat(`solidcraft/${next.format + 1}`, 'x', undefined, next),
    new RegExp(`format ${next.format + 1}\\)\\. Arrow runs SolidCraft ${escape(next.version)} \\(format ${next.format}\\)`));
  assert.equal(checkFormat(`solidcraft/${next.format}`, 'x', undefined, next), next.format);
});

test('format policy: anything that is not a SolidCraft format is refused as before', () => {
  for (const value of NOT_SOLIDCRAFT) {
    assert.equal(formatNumber(value), null, String(value));
    assert.throws(() => checkFormat(value, 'document'), /^Error: document: must be SolidCraft JSON \(format solidcraft\/1 to solidcraft\/\d+\)$/);
  }
});

test('format policy: Caribou sections (lib.mjs) accept older formats and explain newer ones', () => {
  const section = (format) => JSON.stringify({ format, params: [], features: [
    { id: 1, type: 'import', file: 'frame.step', step: '', step_blob: 'blobs/' + 'a'.repeat(64) + '.step' }] });
  assert.equal(sectionRefs(section('solidcraft/1')).refs.size, 1);
  assert.equal(sectionRefs(section(`solidcraft/${pin.format}`)).refs.size, 1);
  assert.throws(() => sectionRefs(section(`solidcraft/${newer}`), undefined, 'pull request'),
    { code: 'invalid_argument', message: newerFormatMessage('pull request', newer) });
  assert.throws(() => sectionRefs(section('solidcraft/092')), /document: must be SolidCraft JSON \(format solidcraft\/1 to solidcraft\/\d+\) with features and params arrays/);
});

test('Caribou sections: renamed imported bodies (requested_body_names) are names, never references', () => {
  // The 17 Dec frame names its three adapter solids after their part number this way.
  const section = (names) => JSON.stringify({ format: 'solidcraft/92', params: [], features: [
    { id: 1, type: 'import', file: '01_Frame.step', step: '', step_blob: 'blobs/' + 'a'.repeat(64) + '.step',
      body_names: ['60mm_folding_adapter_1-1'], requested_body_names: names }] });
  assert.equal(sectionRefs(section(['', 'ST-ADAPT-003-60mm_Folding_Arm_Adapter [60mm_folding_adapter_1-1]'])).refs.size, 1);
  assert.throws(() => sectionRefs(section(['blobs/' + 'b'.repeat(64) + '.step'])), /geometry references belong only/);
});

test('format policy: the checker version may be the pinned release or a newer one', () => {
  for (const version of [pin.version, `${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`]) {
    assert.equal(pinnedOrNewer(version), true, version);
  }
  const older = patch ? `${major}.${minor}.${patch - 1}` : `${major}.${minor - 1}.99`;
  for (const version of [older, `${major}.${minor}`, `${pin.version}-rc.1`, ` ${pin.version}`, undefined, 65]) {
    assert.equal(pinnedOrNewer(version), false, String(version));
  }
});

test('format policy: the checker (verify.py) agrees with the app', () => {
  const script = [
    'import json, sys',
    'sys.path.insert(0, sys.argv[1])',
    'import verify',
    'results = {}',
    'for value in json.loads(sys.argv[2]):',
    '    try:',
    '        results[str(value)] = verify.check_format(value, "frame.json")',
    '    except ValueError as error:',
    '        results[str(value)] = str(error)',
    'print(json.dumps(results))',
  ].join('\n');
  const values = ['solidcraft/1', `solidcraft/${pin.format}`, `solidcraft/${newer}`, 'solidcraft/092', 'freecad/1', 92, null];
  const results = JSON.parse(execFileSync('python3', ['-I', '-c', script, app('scripts/cad/check'), JSON.stringify(values)], { encoding: 'utf8' }));
  assert.equal(results['solidcraft/1'], 1);
  assert.equal(results[`solidcraft/${pin.format}`], pin.format);
  assert.equal(results[`solidcraft/${newer}`], newerFormatMessage('frame.json', newer));
  for (const junk of ['solidcraft/092', 'freecad/1', '92', 'None']) assert.equal(results[junk], 'Unsupported design format.');
});

test('sync: Editor.Dockerfile and the editor bridge match the pin', () => {
  assert.deepEqual(staleFiles(pin, readApp), []);
  assert.match(readApp('scripts/cad/stage/Editor.Dockerfile'),
    new RegExp(`^FROM ${pin.web.image}:${pin.version}@${pin.web.digest} AS editor$`, 'm'));
  assert.ok(readApp('cad-editor/bridge.html').includes(`const solidcraft={version:'${pin.version}',format:${pin.format}};`));
});

test('sync: a new pin marks both files stale; rewriting changes only their pinned line', () => {
  // A new pin: the two pinned lines, and the model caches (made for another build) are stale.
  // A new pin: the two pinned lines, and the model caches (made for another build) are stale; so is
  // bridge.html's copy of the list when it has any (the new pin starts with none).
  const stale = staleFiles(next, readApp);
  const pinned = DERIVED.slice(0, 2);
  const listed = Object.keys(readCaches(readApp).caches).length > 0;
  assert.deepEqual(stale.map((s) => s.file), ['scripts/cad/model-caches.json', ...pinned.map((d) => d.file),
    ...(listed ? ['cad-editor/bridge.html'] : [])]);
  assert.equal(stale[1].expected, `FROM ghcr.io/tangency-labs/solidcraft-web:${next.version}@sha256:${'1'.repeat(64)} AS editor`);
  assert.equal(stale[2].expected, `const solidcraft={version:'${next.version}',format:${next.format}};`);
  if (listed) assert.equal(stale[3].expected, 'const modelCaches={"engine":"","caches":{}};');
  const empty = cachesFor(next, readCaches(readApp));
  assert.deepEqual(empty, { solidcraft: next.version, image: next.web.digest, engine: '', caches: {} });
  const files = new Map([...new Set(DERIVED.map((d) => d.file))].map((f) => [f, readApp(f)]));
  for (const d of DERIVED) files.set(d.file, rewrite(files.get(d.file), d, next, empty));
  files.set('scripts/cad/model-caches.json', JSON.stringify(empty));
  assert.deepEqual(staleFiles(next, (file) => files.get(file)), []);
  for (const derived of pinned) {
    const before = readApp(derived.file).split('\n');
    const after = files.get(derived.file).split('\n');
    assert.equal(after.length, before.length);
    const lines = DERIVED.filter((d) => d.file === derived.file && d.expected(next, empty) !== d.expected(pin, readCaches(readApp))).length;
    assert.equal(after.filter((line, i) => line !== before[i]).length, lines, derived.file);
    assert.equal(rewrite(files.get(derived.file), derived, next, empty), files.get(derived.file), 'idempotent');
  }
  assert.throws(() => rewrite('FROM node:22\n', DERIVED[0], next), /found 0/);
  assert.match(staleFiles(pin, () => 'no pinned line').find((s) => s.file.endsWith('Dockerfile')).problem, /found 0/);
  assert.match(staleFiles(pin, () => 'no pinned line')[0].problem, /not JSON/);
});

test('sync: the command line checks, explains and rewrites', () => {
  // A copy of just the files the tool reads, in the same layout as app/.
  const root = mkdtempSync(join(tmpdir(), 'solidcraft-pin-'));
  try {
    for (const file of ['scripts/cad/solidcraft-pin.mjs', 'scripts/cad/solidcraft.mjs', 'scripts/cad/solidcraft.json',
      'scripts/cad/model-caches.mjs', 'scripts/cad/model-caches.json', ...DERIVED.map((d) => d.file)]) {
      mkdirSync(join(root, file, '..'), { recursive: true });
      cpSync(app(file), join(root, file));
    }
    const tool = join(root, 'scripts/cad/solidcraft-pin.mjs');
    const run = (mode) => spawnSync(process.execPath, [tool, mode], { encoding: 'utf8' });
    assert.equal(run('--check').status, 0);

    writeFileSync(join(root, 'scripts/cad/solidcraft.json'), JSON.stringify(next, null, 2) + '\n');
    const stale = run('--check');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, new RegExp('scripts/cad/stage/Editor\\.Dockerfile does not match scripts/cad/solidcraft\\.json:\n' +
      `- FROM .*:${escape(pin.version)}@${pin.web.digest} AS editor\n\\+ FROM .*:${escape(next.version)}@sha256:1{64} AS editor`));
    assert.ok(stale.stderr.includes(`+ const solidcraft={version:'${next.version}',format:${next.format}};`));
    assert.match(stale.stderr, /Run: node scripts\/cad\/solidcraft-pin\.mjs --write/);
    assert.match(stale.stderr, /model-caches\.json does not match/);
    assert.equal(run('--write').status, 0);
    assert.equal(run('--check').status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'scripts/cad/model-caches.json'), 'utf8')),
      { solidcraft: next.version, image: next.web.digest, engine: '', caches: {} });
    assert.match(readFileSync(join(root, 'scripts/cad/stage/Editor.Dockerfile'), 'utf8'),
      new RegExp(`^FROM .*:${escape(next.version)}@sha256:1{64} AS editor$`, 'm'));

    writeFileSync(join(root, 'scripts/cad/solidcraft.json'), JSON.stringify({ ...next, format: 0 }));
    const invalid = run('--check');
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /SolidCraft pin: .*solidcraft\.json is invalid: format must be/);
    assert.equal(run('--sideways').status, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
