// Make, verify and list the model caches for the pinned SolidCraft web build (decision d-2ee9b,
// model-caches.mjs, README.md "Model caches"). Run only by Arrow's own pipeline on the Mac mini
// (the daily upgrade, or by hand for the live pin), never from a proposal, draft or upload:
//
//   node scripts/cad/make-caches.mjs --runtime DIR --image sha256:<digest> --caribou REPO [--ref origin/main]
//        --out DIR [--write] [--only airframe,sensors] [--keep]
//
// --runtime  the web build: /srv/solidcraft of the pinned image (stage.py extracts and checks it);
//            every file is checked against its build.json here again.
// --image    that image's digest; must be the pin's (solidcraft.json web.digest).
// --caribou  a project-caribou clone; sections are read at --ref (default origin/main), which must be
//            on origin/main: published revisions only.
// --out      where the cached files go, each named by its SHA-256 (objects/<sha256>), with report.json
//            and the new model-caches.json. --write also writes that list into this checkout and
//            runs solidcraft-pin.mjs --write (bridge.html's copy).
//
// For each source (the airframe, when Caribou's three airframe sections are a release's; each native
// section; aircraftPackage refuses one whose record is in no listed release, as the editor would) it builds the plain file exactly as the editor gets it
// today, opens it in headless Chrome with this web build and lets it rebuild (the import path), opens it
// again and saves it with its model cache, and then opens that cached file in a fresh profile. The cache
// is kept only if the cached open adopted the model (no rebuild) and every body matches the import
// path: same names and order, topology and face types, closed, visible, volume and area (relative 1e-7
// plus 1e-6), centre of mass and bounds (1e-5 mm), the gate's tolerances (check/gate.py), and the
// timeline has the same features and no errors. It is listed only if it is worth it: the cached open
// takes at most half the import path's time and saves at least 10 s (the native sections, which open in
// 5-13 s from their records, don't qualify today). Exit 0: every source verified (listed or not worth
// it); 1: some source failed (the list leaves it out, so it opens as before); 2: could not run.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { aircraftPackage } from '../../src/modules/cad/DesktopFile.ts';
import { releases } from '../../src/modules/cad/releases.ts';
import { pin } from './solidcraft.mjs';
import { CACHE_SECTIONS, MAX_CACHE_BYTES, cacheProblems } from './model-caches.mjs';

const APP = new URL('../../', import.meta.url);
const store = 'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const log = (...parts) => console.error(new Date().toISOString().slice(11, 19), ...parts);
const NATIVE = { propulsion: '02_Propulsion', power: '03_Power', avionics: '04_Avionics_CMAIN', sensors: '05_Sensors',
  harness: '08_Harness', fasteners: '09_Fasteners' };
const AIRFRAME = ['frame', 'mounts-and-guides', 'landing-gear'];

// ---------------------------------------------------------------------------------------------
// The comparison: the import path's bodies against the cached open's (exported for the tests).

const TOL = { relative: 1e-7, absolute: 1e-6, mm: 1e-5 };
const near = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const exact = ['name', 'closed', 'visible', 'faces', 'edges', 'vertices', 'measured_by'];
export function bodyDifferences(plain, cached) {
  const out = [];
  if (!Array.isArray(plain) || !Array.isArray(cached) || !plain.length) return ['no bodies'];
  if (plain.length !== cached.length) return [`${plain.length} bodies on import, ${cached.length} cached`];
  plain.forEach((a, i) => {
    const b = cached[i], at = `body ${i} ${String(a?.name).slice(0, 60)}`;
    for (const key of exact) if (a?.[key] !== b?.[key]) out.push(`${at}: ${key} ${a?.[key]} vs ${b?.[key]}`);
    for (const key of ['face_types', 'kernel', 'notes'])
      if (JSON.stringify(a?.[key]) !== JSON.stringify(b?.[key])) out.push(`${at}: ${key} differs`);
    for (const key of ['volume_mm3', 'area_mm2']) {
      const x = a?.[key], y = b?.[key];
      if (!(x === y || near(x, y, TOL.relative * Math.max(Math.abs(x), Math.abs(y)) + TOL.absolute))) out.push(`${at}: ${key} ${x} vs ${y}`);
    }
    const vectors = [['center_of_mass', a?.center_of_mass, b?.center_of_mass], ['bbox.min', a?.bbox?.min, b?.bbox?.min], ['bbox.max', a?.bbox?.max, b?.bbox?.max]];
    for (const [key, x, y] of vectors)
      if (!(x == null && y == null) &&
          (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length || !x.every((v, j) => v === y[j] || near(v, y[j], TOL.mm))))
        out.push(`${at}: ${key} ${JSON.stringify(x)} vs ${JSON.stringify(y)}`);
  });
  return out;
}
// The largest relative difference of any measure, for the report (phase 1 saw 8e-12 in bounds).
export function worstRelative(plain, cached) {
  let worst = 0;
  const walk = (x, y) => {
    if (typeof x === 'number' && typeof y === 'number' && x !== y) worst = Math.max(worst, Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y)));
    else if (x && y && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], y[k]);
  };
  plain.forEach((a, i) => walk(a, cached[i]));
  return worst;
}

// A cached file: exactly the plain file's design and blobs, with SolidCraft's own cache entries.
// The design may differ only in its name (SolidCraft saves the file's name) and format (the pinned
// release's). Returns the problems.
export function containerProblems(plainZip, cachedZip, format) {
  const problems = [];
  const plain = unzipSync(plainZip), cached = unzipSync(cachedZip);
  for (const name of Object.keys(cached)) {
    if (name === 'document.json' || name === 'container.json') continue;
    if (name.startsWith('blobs/')) {
      if (!plain[name]) problems.push(`${name} is not in the plain file`);
      else if (sha256(plain[name]) !== sha256(cached[name])) problems.push(`${name} differs from the plain file`);
    } else if (!/^cache\/[a-z_]+\.(json|bin)$/.test(name) && name !== 'cache/thumbnail.png') problems.push(`unexpected entry ${name}`);
  }
  for (const name of Object.keys(plain)) if (name.startsWith('blobs/') && !cached[name]) problems.push(`${name} is missing`);
  if (!cached['cache/model.json'] || !cached['cache/bodies.bin']) return [...problems, 'no model cache'];
  let model, a, b;
  try {
    model = JSON.parse(new TextDecoder().decode(cached['cache/model.json']));
    a = JSON.parse(new TextDecoder().decode(plain['document.json']));
    b = JSON.parse(new TextDecoder().decode(cached['document.json']));
  } catch { return [...problems, 'unreadable JSON']; }
  if (!/^solidcraft-model-cache\/\d+$/.test(model.format ?? '')) problems.push(`cache format ${model.format}`);
  if (!/\/wasm32-/.test(model.evaluation ?? '')) problems.push(`not a web build's cache (${model.evaluation})`);
  if (model.document !== sha256(cached['document.json'])) problems.push('the cache is for another design');
  if (model.payload !== sha256(cached['cache/bodies.bin'])) problems.push('the cache payload does not match');
  if (b.format !== `solidcraft/${format}`) problems.push(`saved as ${b.format}`);
  // Same values, in any key order (SolidCraft writes its maps in its own order).
  const stable = v => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (!['name', 'format'].includes(key) && stable(a[key]) !== stable(b[key])) problems.push(`design differs in ${key}`);
  return problems;
}

// ---------------------------------------------------------------------------------------------

function options(argv) {
  const o = { ref: 'origin/main', write: false, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') o.write = true;
    else if (a === '--keep') o.keep = true;
    else if (['--runtime', '--image', '--caribou', '--ref', '--out', '--only'].includes(a)) o[a.slice(2)] = argv[++i];
    else throw Error(`unknown argument ${a}`);
  }
  for (const k of ['runtime', 'image', 'caribou', 'out']) if (!o[k]) throw Error(`--${k} is required`);
  if (o.image !== pin.web.digest) throw Error(`--image ${o.image} is not the pin's ${pin.web.digest} (SolidCraft ${pin.version})`);
  if (o.only) o.only = o.only.split(',').map(s => s.trim());
  if (o.only?.some(s => !CACHE_SECTIONS.includes(s))) throw Error(`--only takes ${CACHE_SECTIONS.join(', ')}`);
  return o;
}

// The runtime, checked file by file against its build.json; its engine is the one .wasm's digest.
function checkRuntime(dir) {
  const build = JSON.parse(readFileSync(join(dir, 'build.json'), 'utf8'));
  if (!String(build.version).startsWith(pin.version + '-')) throw Error(`runtime ${build.version} is not SolidCraft ${pin.version}`);
  for (const f of build.files) {
    if (/(^|\/)\.\.(\/|$)/.test(f.file) || f.file.startsWith('/')) throw Error(`bad runtime path ${f.file}`);
    if (sha256(readFileSync(join(dir, f.file))) !== f.sha256) throw Error(`runtime file ${f.file} does not match build.json`);
  }
  const wasm = build.files.filter(f => /_bg\.wasm$/.test(f.file));
  if (wasm.length !== 1) throw Error('runtime has no single engine .wasm');
  return { version: build.version, engine: wasm[0].sha256 };
}

// Published sources only: Caribou's sections at a commit on origin/main.
function caribouSections(repo, ref) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 64 << 20 });
  const commit = git('rev-parse', '--verify', ref + '^{commit}').toString().trim();
  try { git('merge-base', '--is-ancestor', commit, 'origin/main'); }
  catch { throw Error(`${ref} (${commit.slice(0, 12)}) is not on project-caribou origin/main: caches come from published revisions only`); }
  const read = key => {
    for (const dir of ['pt1.5/cad/solidcraft', 'cad/solidcraft']) {
      try { return git('show', `${commit}:${dir}/${key}.json`).toString('utf8'); } catch { /* next */ }
    }
    return undefined;
  };
  return { commit, read };
}

async function fetchVerified(hash, bytes) {
  const res = await fetch(store + hash, { redirect: 'error', signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw Error(`${hash.slice(0, 12)}: HTTP ${res.status}`);
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length !== bytes || sha256(data) !== hash) throw Error(`${hash.slice(0, 12)}: wrong bytes`);
  return data;
}

// What to cache: {section, source, name, plain (bytes), bodies, timeline}.
async function sources(o) {
  const { commit, read } = caribouSections(o.caribou, o.ref);
  const want = s => !o.only || o.only.includes(s);
  const out = [];
  const texts = Object.fromEntries([...AIRFRAME, ...Object.keys(NATIVE)].map(k => [k, read(k)]));
  if (want('airframe')) {
    const src = k => texts[k] && sha256(texts[k]);
    const release = releases.find(r => AIRFRAME.every(k => r.airframe[k].src === src(k)));
    if (release) out.push({ section: 'airframe', source: release.airframeCache.hash, name: 'Caribou-PT15-Airframe',
      plain: () => fetchVerified(release.airframeCache.hash, release.airframeCache.bytes), bodies: release.airframeCache.parts });
    else log('airframe: Caribou', commit.slice(0, 12), 'is not a listed release\'s airframe; no airframe cache');
  }
  for (const key of Object.keys(NATIVE)) {
    if (!want(key) || !texts[key]) continue;
    const text = texts[key];
    out.push({ section: key, source: sha256(text), name: 'Caribou-PT15-' + key, plain: () => aircraftPackage({ key, text }),
      bodies: undefined, first: NATIVE[key] });
  }
  return { commit, list: out };
}

// A loopback server: the runtime as shipped, the plain files, and uploads from the page.
function serve(runtime, files, uploads) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json',
    '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (req.method === 'PUT' && /^\/upload\/[A-Za-z0-9-]+$/.test(path)) {
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > 256 << 20) req.destroy(); else chunks.push(c); });
      req.on('end', () => { uploads.set(path.slice(8), Buffer.concat(chunks)); res.writeHead(204); res.end(); });
      return;
    }
    const file = /^\/files\/([A-Za-z0-9-]+)\.sc$/.exec(path)?.[1];
    if (file && files.has(file)) {
      const bytes = files.get(file);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': 'no-store' });
      return res.end(bytes);
    }
    const rel = path === '/' ? 'index.html' : path.slice(1);
    const full = resolve(runtime, rel);
    if (!full.startsWith(resolve(runtime) + '/') || !existsSync(full) || !statSync(full).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(full));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

// One open in a fresh profile: navigation to bodies, then the timeline and every body measured.
// mode: 'app' (the full app, whose /opfs is real: for saving), 'webgl' (the full workspace, as the bridge
// opens a native section) or 'embed' (the embedded editor, as the bridge opens the airframe).
const OPEN_MS = 15 * 60_000;
const WORTH_MS = 10_000;
async function open(chrome, origin, file, bodies, mode) {
  const context = await chrome.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(OPEN_MS);
    let crashed = '';
    page.on('crash', () => { crashed = 'the page crashed'; });
    const started = Date.now();
    await page.goto(`${origin}/?${mode === 'embed' ? 'embed=editor' : mode}&open=${encodeURIComponent('/files/' + file + '.sc')}`);
    await page.waitForFunction(() => window.solidcraft?.execute, null, { polling: 50, timeout: 300000 });
    const state = await Promise.race([page.evaluate(async ({ n, until }) => {
      const s = window.solidcraft;
      for (let last = -1, same = 0; ;) {
        if (Date.now() > until) {
          const shown = document.body.innerText.replace(/\s+/g, ' ').slice(0, 200);
          throw Error(`no ${n || ''} bodies in time (last count ${last}); the page says: ${shown}`);
        }
        const st = await s.inspect({ timeline: 'summary', bodies: 'names' });
        const count = st.bodies.length;
        // A known count, or (a section without one) the same non-zero count for two seconds.
        if (n ? count >= n : (count && count === last && ++same >= 20)) return count;
        if (count !== last) same = 0;
        last = count;
        await new Promise(r => setTimeout(r, 100));
      }
    }, { n: bodies ?? 0, until: Date.now() + OPEN_MS }),
    new Promise((_, fail) => setTimeout(() => fail(Error(crashed || 'the open never finished')), OPEN_MS + 60_000).unref())]);
    const ms = Date.now() - started;
    const timer = (what) => new Promise((_, fail) => setTimeout(() => fail(Error(crashed || what)), OPEN_MS).unref());
    const info = await Promise.race([timer('measuring every body took too long'), page.evaluate(async () => {
      const s = window.solidcraft;
      const m = await s.inspect({ timeline: 'summary', measure: true });
      const docs = (await s.execute('document.list', {})).documents;
      return { bodies: m.bodies, timeline: m.timeline.map(f => ({ name: f.name, error: !!f.error })), active: docs.find(d => d.active)?.name };
    })]);
    return { ms, count: state, ...info, page, context };
  } catch (e) { await context.close(); throw e; }
}

async function make(chrome, origin, item, uploads) {
  const run = await open(chrome, origin, item.name, item.bodies, 'app');
  try {
    const saved = await Promise.race([new Promise((_, fail) => setTimeout(() => fail(Error('saving with the cache took too long')), OPEN_MS).unref()),
      run.page.evaluate(async name => {
      const s = window.solidcraft;
      const result = await s.execute('file.save_as', { path: '/opfs/' + name + '.sc' });
      const root = await navigator.storage.getDirectory();
      const file = await (await root.getFileHandle(name + '.sc')).getFile();
      const put = await fetch('/upload/' + name, { method: 'PUT', body: file });
      return { result, bytes: file.size, ok: put.ok };
    }, item.name)]);
    if (!saved.ok || !uploads.has(item.name)) throw Error('could not read the saved file back');
    return { ms: run.ms, bytes: uploads.get(item.name) };
  } finally { await run.context.close(); }
}

async function main() {
  const o = options(process.argv.slice(2));
  const runtime = checkRuntime(o.runtime);
  log('runtime', runtime.version, 'engine', runtime.engine.slice(0, 16));
  const { commit, list } = await sources(o);
  log('Caribou', commit.slice(0, 12), '·', list.map(i => i.section).join(', '));
  const objects = join(o.out, 'objects');
  mkdirSync(objects, { recursive: true, mode: 0o755 });
  const files = new Map(), uploads = new Map();
  const server = await serve(o.runtime, files, uploads);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const pw = createRequire(new URL('package.json', APP))('playwright-core');
  let chrome;
  const report = { solidcraft: runtime.version, image: o.image, engine: runtime.engine, caribou: commit, results: [] };
  const caches = {};
  try {
    for (const item of list) {
      const row = { section: item.section, source: item.source };
      report.results.push(row);
      try {
        // A fresh browser for each source: one that crashes or hangs takes nothing else with it.
        await chrome?.close().catch(() => {});
        chrome = await pw.chromium.launch({ channel: 'chrome', headless: true });
        const plain = await item.plain();
        row.plainBytes = plain.length;
        files.set(item.name, plain);
        log(item.section, 'import path…');
        const mode = item.section === 'airframe' ? 'embed' : 'webgl';
        const before = await open(chrome, origin, item.name, item.bodies, mode);
        await before.context.close();
        row.importMs = before.ms;
        if (item.first && before.timeline[0]?.name !== item.first) throw Error(`opens as ${before.timeline[0]?.name}, not ${item.first}`);
        if (before.timeline.some(f => f.error)) throw Error('the import path has feature errors');
        if (item.bodies && before.bodies.length !== item.bodies) throw Error(`${before.bodies.length} bodies, not ${item.bodies}`);
        item.bodies = before.bodies.length;
        log(item.section, before.bodies.length, 'bodies in', before.ms, 'ms; saving with its cache…');
        const made = await make(chrome, origin, item, uploads);
        row.makeMs = made.ms;
        if (o.keep) writeFileSync(join(o.out, item.section + '-made.sc'), made.bytes);
        const problems = containerProblems(plain, made.bytes, pin.format);
        if (problems.length) throw Error('cached file: ' + problems.slice(0, 4).join('; '));
        const hash = sha256(made.bytes);
        files.set(item.name + '-cached', made.bytes);
        const after = await open(chrome, origin, item.name + '-cached', before.bodies.length, mode);
        await after.context.close();
        Object.assign(row, { cache: hash, cacheBytes: made.bytes.length, cachedMs: after.ms, bodies: before.bodies.length });
        if (JSON.stringify(before.timeline) !== JSON.stringify(after.timeline)) throw Error('the cached timeline differs');
        const differences = bodyDifferences(before.bodies, after.bodies);
        row.worstRelative = worstRelative(before.bodies, after.bodies);
        if (differences.length) throw Error(`${differences.length} differences: ${differences.slice(0, 3).join('; ')}`);
        // Worth it: listed only when the cache at least halves the open and saves 10 s or more. That
        // also shows SolidCraft adopted it (it rebuilds silently on any key mismatch, correct but no
        // faster). A design that already opens in seconds (the native sections, from their records)
        // gains a few seconds for twice the download, so it stays as it is.
        if (after.ms > before.ms / 2 || before.ms - after.ms < WORTH_MS || made.bytes.length > MAX_CACHE_BYTES) {
          row.listed = false;
          row.ok = true;
          row.note = made.bytes.length > MAX_CACHE_BYTES ? `not listed: ${made.bytes.length} bytes, over the public store's ${MAX_CACHE_BYTES} per object`
            : `not listed: opens in ${(after.ms / 1000).toFixed(1)} s cached against ${(before.ms / 1000).toFixed(1)} s, for ${(made.bytes.length / plain.length).toFixed(1)}× the bytes`;
          log(item.section, row.note);
          continue;
        }
        const path = join(objects, hash);
        writeFileSync(path + '.partial', made.bytes, { mode: 0o644 });
        renameSync(path + '.partial', path);
        caches[item.source] = { section: item.section, cache: hash, bytes: made.bytes.length, bodies: before.bodies.length };
        row.ok = true; row.listed = true;
        log(item.section, 'cached', hash.slice(0, 12), made.bytes.length, 'bytes; opens in', after.ms, 'ms, import', before.ms, 'ms');
      } catch (e) {
        row.ok = false; row.error = String(e.message || e).slice(0, 500);
        log(item.section, 'FAILED', row.error);
      } finally { files.delete(item.name); files.delete(item.name + '-cached'); uploads.clear(); }
    }
  } finally { await chrome?.close().catch(() => {}); server.close(); }
  const manifest = { solidcraft: pin.version, image: pin.web.digest, engine: Object.keys(caches).length ? runtime.engine : '', caches };
  const problems = cacheProblems(manifest, pin);
  if (problems.length) throw Error('new list: ' + problems.join('; '));
  writeFileSync(join(o.out, 'model-caches.json'), JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(join(o.out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  if (o.write) {
    writeFileSync(new URL('scripts/cad/model-caches.json', APP), JSON.stringify(manifest, null, 2) + '\n');
    execFileSync(process.execPath, [new URL('scripts/cad/solidcraft-pin.mjs', APP).pathname, '--write'], { stdio: 'inherit' });
  }
  const failed = report.results.filter(r => !r.ok);
  console.log(JSON.stringify({ ok: !failed.length, made: Object.keys(caches).length, failed: failed.map(r => r.section), out: o.out }));
  return failed.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(code => { process.exitCode = code; }, e => { console.error('make-caches:', e.message); process.exitCode = 2; });
}
