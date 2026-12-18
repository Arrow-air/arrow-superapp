// The assembly overview's layer for one Caribou section (OverviewMesh.ts, format v2): every distinct
// part body once, in its part's frame, and a placement for each body of the section, so repeated parts
// (six propulsion systems, six CBC systems, 1,270 fasteners of 41 kinds) are stored once.
//
//   node scripts/cad/overview/build.mjs <solidcraft-cli> <section.sc> <section.json> <number> <out dir> [work dir]
//
// <section.sc>: the section's own package (section-package.py makes one from the complete release and
// the Git JSON); <section.json>: that Git JSON, whose SHA-256 the layer is pinned to; <number>: the
// section's number in the release (01 frame … 09 fasteners). Writes <out dir>/<sha256>.bin and prints its
// entry (src, count, preview, meshBytes, inflated, markers) and statistics as one JSON line. With the
// same CLI release and inputs the output is the same, byte for byte.
//
// With the pinned SolidCraft CLI:
//  1. eval: the section's bodies, in SolidCraft's order and names (the names picking uses).
//  2. file.export GLB with hierarchy: the occurrence tree. Each body is a mesh node under its placement;
//     nodes sharing a mesh are placements of one part body. Its name in the evaluation is
//     "body (occurrence path)", or the plain body name for one placement of each.
//  3. file.export OBJ of one placement per part body, chord-only curved faces and compact flat faces,
//     at a chord tolerance chosen by the body's size (chordFor), with the exporter's normals: smooth
//     across each CAD face, split along its edges. Brought into the part's frame with the inverse
//     of that placement's transform. That export sometimes leaves faces out (SolidCraft 0.67.1: a
//     motor ring lost its lowest 4.2 mm): a part whose box falls short is exported again with the
//     shaped mesher, and drawn from the GLB if it is still short.
//  4. Simplified within an error by size (errorFor), keeping the exporter's vertices and normals; a part
//     still over its share of triangles (capFor) is welded, simplified and given creased normals.
// Display only: never design, comparison or measurement geometry.
//
// File: gzip( u32 header length | header JSON padded to 4 | positions | normals | indices | matrices )
//   header {v:2,k,src,approx,parts:[[vertices,indices,min x,y,z,step x,y,z]] (mm = min + q * step),
//           rows:[[name,part,matrix(,1 when approx)]],
//           blocks:[positions,normals,indices,matrices] (byte lengths), vertices, indices, matrices}
//   positions: meshopt vertex codec (v0: three's decoder), uint16 x4, each part on its own grid (a third of its error)
//   normals: meshopt vertex codec (v0) of int8 x4, octahedral filter
//   indices: meshopt index codec, uint32, into all vertices (each part's after the previous parts')
//   matrices: float32 x12 per distinct placement, column-major 3x4 (rotation columns, then translation), mm
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [cli, sc, sectionJson, idxArg, outDir, workArg] = process.argv.slice(2);
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const work = resolve(workArg || mkdtempSync(join(tmpdir(), 'ov-')));
mkdirSync(work, { recursive: true });
const raw = readFileSync(sectionJson);
const src = createHash('sha256').update(raw).digest('hex');
const sha = b => createHash('sha256').update(b).digest('hex');
const env = { ...process.env, HOME: join(work, 'home') };
mkdirSync(env.HOME, { recursive: true });
const t0 = Date.now();
const log = (...a) => console.error(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

// How far (mm) the overview may stray from a body of this size (its largest box side, mm): half a pixel
// when one bay fills a laptop screen (about 0.6 mm a pixel), less for a small part so it keeps its shape.
const errorFor = size => Math.min(0.3, Math.max(0.03, size / 100));
// The export's chord tolerance: the largest of these within that error.
const CHORDS = [0.02, 0.05, 0.1, 0.2, 0.3];
const chordFor = size => CHORDS.filter(c => c <= errorFor(size) + 1e-9).pop() ?? CHORDS[0];
// At most this many triangles for a body of this size: 30 a millimetre (an ESC's 13 mm capacitor came
// out at 11,000). A part placed many times (a resistor 864 times, a screw 168 times) gets fewer, since
// it is drawn every time: divided by (placements / 6) to the power 0.4.
const capFor = (size, uses) => Math.max(12, Math.min(12000, Math.round(30 * size / Math.pow(Math.max(1, uses / 6), 0.4))));
const CREASE = Math.cos(35 * Math.PI / 180);
function creased(P, idx) {
  const nf = idx.length / 3, fn = new Float64Array(nf * 3), un = new Float64Array(nf * 3);
  const faces = new Map();
  for (let f = 0; f < nf; f++) {
    const [a, b, c] = [idx[f * 3], idx[f * 3 + 1], idx[f * 3 + 2]];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    fn.set([nx, ny, nz], f * 3); un.set([nx / l, ny / l, nz / l], f * 3);
    for (const v of [a, b, c]) { if (!faces.has(v)) faces.set(v, []); faces.get(v).push(f); }
  }
  const positions = [], normals = [], indices = [], seen = new Map();
  for (let f = 0; f < nf; f++) for (let j = 0; j < 3; j++) {
    const v = idx[f * 3 + j];
    let x = 0, y = 0, z = 0;
    for (const g of faces.get(v)) if (un[f * 3] * un[g * 3] + un[f * 3 + 1] * un[g * 3 + 1] + un[f * 3 + 2] * un[g * 3 + 2] >= CREASE) {
      x += fn[g * 3]; y += fn[g * 3 + 1]; z += fn[g * 3 + 2]; }
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    const key = v + ':' + Math.round(x * 127) + ',' + Math.round(y * 127) + ',' + Math.round(z * 127);
    let at = seen.get(key);
    if (at === undefined) { at = positions.length / 3; seen.set(key, at); positions.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); normals.push(x, y, z); }
    indices.push(at);
  }
  return { positions, normals, indices };
}
function simplified(positions, indices, cap, limit) {
  const key = new Map(), wp = [], wi = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i], k = positions[v * 3].toFixed(5) + ',' + positions[v * 3 + 1].toFixed(5) + ',' + positions[v * 3 + 2].toFixed(5);
    let at = key.get(k);
    if (at === undefined) { at = wp.length / 3; key.set(k, at); wp.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]); }
    wi[i] = at;
  }
  const P = Float32Array.from(wp);
  const [out] = MeshoptSimplifier.simplify(wi, P, 3, cap * 3, limit, ['ErrorAbsolute', 'Prune']);
  return out.length >= 3 ? creased(P, out) : null;
}

function cliRun(steps, label) {
  const script = join(work, label + '.json');
  writeFileSync(script, JSON.stringify(steps));
  const p = spawnSync(cli, ['run', script, '--in', resolve(sc), '--quiet'], { env, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 7200e3 });
  if (p.status !== 0) throw Error(label + ' failed: ' + (p.stderr || '').slice(-800));
}

// 1. The section's bodies.
const evalPath = join(work, 'eval.json');
if (!existsSync(evalPath)) {
  const p = spawnSync(cli, ['eval', resolve(sc), '--quiet', '--json-out', evalPath], { env, encoding: 'utf8', timeout: 3600e3 });
  if (p.status !== 0) throw Error('eval failed: ' + (p.stderr || '').slice(-800));
}
const bodies = JSON.parse(readFileSync(evalPath, 'utf8')).bodies;
const names = bodies.map(b => b.name);
const index = new Map(names.map((n, i) => [n, i]));
if (index.size !== names.length) throw Error('duplicate body names');
log('eval', names.length, 'bodies');

// 2. The occurrence tree.
const glbPath = join(work, 'tree.glb');
if (!existsSync(glbPath)) cliRun([{ command: 'file.export', params: { path: glbPath, format: 'glb', hierarchy: true, chord: 0.3 } }], 'tree');
const glb = readFileSync(glbPath);
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
const binStart = 20 + jsonLength + 8;
const nodes = gltf.nodes, parent = new Map();
nodes.forEach((n, i) => (n.children || []).forEach(c => parent.set(c, i)));
const roots = nodes.map((_, i) => i).filter(i => !parent.has(i));
if (roots.length !== 1) throw Error('expected one root node');

// Column-major 4x4 helpers.
const mul = (a, b) => { const r = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += a[k * 4 + rr] * b[c * 4 + k];
  return r; };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n) {
  if (n.matrix) return n.matrix.slice();
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
// World in the section's frame (mm, Z up): the root only converts to glTF's metres and Y up.
const world = new Map(), path = new Map();
(function walk(i, m, p) {
  for (const c of nodes[i].children || []) {
    const mc = mul(m, local(nodes[c]));
    world.set(c, mc);
    const pc = [...p, nodes[c].name];
    path.set(c, pc);
    walk(c, mc, pc);
  }
})(roots[0], I, []);
const meshNodes = nodes.map((n, i) => i).filter(i => nodes[i].mesh !== undefined);
const partName = m => gltf.meshes[m].name;
// Each body of the evaluation: its placement node.
const placed = new Array(names.length);
const plainUsed = new Set();
const byMesh = new Map();
for (const i of meshNodes) {
  const m = nodes[i].mesh, name = partName(m), p = path.get(i);
  const qualified = name + ' (' + p.slice(0, -1).join('/') + ')';
  let k = index.get(qualified);
  if (k === undefined || placed[k] !== undefined) {
    k = index.get(name);
    if (k === undefined || placed[k] !== undefined || plainUsed.has(name)) throw Error('no body for node ' + qualified.slice(0, 160));
    plainUsed.add(name);
  }
  placed[k] = i;
  if (!byMesh.has(m)) byMesh.set(m, []);
  byMesh.get(m).push(k);
}
const missing = names.filter((_, k) => placed[k] === undefined);
if (missing.length) throw Error(missing.length + ' bodies without a node, e.g. ' + missing[0]);
for (const ks of byMesh.values()) ks.sort((a, b) => a - b);
log('tree', meshNodes.length, 'placements of', byMesh.size, 'part bodies');

// GLB accessor reader (fallback geometry and part sizes).
function accessor(a) {
  const acc = gltf.accessors[a], view = gltf.bufferViews[acc.bufferView];
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
  const C = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[acc.componentType];
  const start = binStart + (view.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = view.byteStride || comps * C.BYTES_PER_ELEMENT;
  const out = new (C === Float32Array ? Float32Array : Uint32Array)(acc.count * comps);
  for (let i = 0; i < acc.count; i++) for (let j = 0; j < comps; j++) {
    const at = start + i * stride + j * C.BYTES_PER_ELEMENT;
    out[i * comps + j] = C === Float32Array ? glb.readFloatLE(at) : C === Uint32Array ? glb.readUInt32LE(at) : C === Uint16Array ? glb.readUInt16LE(at) : glb[at];
  }
  return out;
}
function glbMesh(m) {
  const positions = [], normals = [], indices = [];
  for (const prim of gltf.meshes[m].primitives) {
    if ((prim.mode ?? 4) !== 4) continue;
    const base = positions.length / 3;
    const p = accessor(prim.attributes.POSITION), n = prim.attributes.NORMAL !== undefined ? accessor(prim.attributes.NORMAL) : null;
    positions.push(...p);
    if (n) normals.push(...n); else normals.push(...new Array(p.length).fill(0));
    const ix = prim.indices !== undefined ? accessor(prim.indices) : Uint32Array.from({ length: p.length / 3 }, (_, i) => i);
    for (const v of ix) indices.push(base + v);
  }
  return { positions, normals, indices };
}
const sizeOf = pos => { let s = 0; for (let j = 0; j < 3; j++) { let lo = Infinity, hi = -Infinity;
  for (let i = j; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); } s = Math.max(s, hi - lo); } return s; };

// 3. One placement of each part body, by chord class.
const parts = [...byMesh.keys()];
const rep = new Map(parts.map(m => [m, byMesh.get(m)[0]]));
const evalSize = k => { const { min, max } = bodies[k].bbox; return Math.max(...max.map((v, j) => v - min[j])); };
const classes = new Map();
for (const m of parts) {
  const c = chordFor(evalSize(rep.get(m)));
  if (!classes.has(c)) classes.set(c, []);
  classes.get(c).push(m);
}
const objPath = c => join(work, 'part-' + String(c).replace('.', '_') + '.obj');
const steps = [...classes].filter(([c]) => !existsSync(objPath(c))).flatMap(([c, ms]) => {
  const list = ms.map(m => names[rep.get(m)]);
  const out = [];
  for (let i = 0; i < list.length; i += 9000) out.push({ command: 'file.export', params: {
    path: list.length > 9000 ? objPath(c).replace('.obj', '-' + i + '.obj') : objPath(c), format: 'obj', bodies: list.slice(i, i + 9000),
    chord: c, curved_faces: 'chord', flat_faces: 'compact' } });
  return out;
});
if (steps.length) cliRun(steps, 'parts');
log('obj', [...classes].map(([c, ms]) => c + ':' + ms.length).join(' '));

// OBJ objects: welded positions, per-corner normals; a vertex is a (position, normal) pair.
const objects = new Map();
function readObj(file) {
  const text = readFileSync(file, 'utf8');
  const v = [], vn = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const c0 = line.charCodeAt(0), c1 = line.charCodeAt(1);
    if (c0 === 118 && c1 === 32) { const s = line.split(' '); v.push(+s[1], +s[2], +s[3]); }
    else if (c0 === 118 && c1 === 110) { const s = line.split(' '); vn.push(+s[1], +s[2], +s[3]); }
    else if (c0 === 111 && c1 === 32) { cur = { faces: [], v, vn }; objects.set(line.slice(2).replace(/\r$/, ''), cur); }
    else if (c0 === 102 && c1 === 32) {
      const s = line.trim().split(' ').slice(1).map(x => { const [a, , b] = x.split('/'); return [Number(a) - 1, b ? Number(b) - 1 : -1]; });
      for (let j = 1; j + 1 < s.length; j++) cur.faces.push(s[0], s[j], s[j + 1]);
    }
  }
}
for (const [c, ms] of classes) {
  if (existsSync(objPath(c))) readObj(objPath(c));
  else for (let i = 0; i < ms.length; i += 9000) readObj(objPath(c).replace('.obj', '-' + i + '.obj'));
}
// Chord-only and compact meshing sometimes leaves faces out (a motor ring lost its lowest 4.2 mm; the
// shaped mesher of the GLB had them). A part whose exported box falls short of its evaluated box by
// more than twice its chord is exported again with the shaped mesher, else drawn from the GLB.
const short = m => {
  const k = rep.get(m), o = objects.get(names[k]);
  if (!o || o.faces.length < 3) return true;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const [vi] of o.faces) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], o.v[vi * 3 + j]); hi[j] = Math.max(hi[j], o.v[vi * 3 + j]); }
  const { min, max } = bodies[k].bbox, size = evalSize(k);
  const gap = Math.max(...[0, 1, 2].flatMap(j => [lo[j] - min[j], max[j] - hi[j]]));
  return gap > Math.max(2 * chordFor(size), 0.05 + 0.005 * size);
};
const retry = parts.filter(short);
const shapedPath = c => join(work, 'shaped-' + String(c).replace('.', '_') + '.obj');
if (retry.length) {
  const by = new Map();
  for (const m of retry) { const c = chordFor(evalSize(rep.get(m))); if (!by.has(c)) by.set(c, []); by.get(c).push(names[rep.get(m)]); }
  const again = [...by].filter(([c]) => !existsSync(shapedPath(c))).map(([c, list]) => ({ command: 'file.export',
    params: { path: shapedPath(c), format: 'obj', bodies: list, chord: c } }));
  if (again.length) cliRun(again, 'shaped');
  for (const c of by.keys()) readObj(shapedPath(c));
}
const stillShort = parts.filter(short);
for (const m of stillShort) objects.delete(names[rep.get(m)]);
log('re-exported', retry.length, 'parts with the shaped mesher;', stillShort.length, 'from the GLB');

const invRigid = m => { // inverse of a rigid 4x4 (rotation + translation), column-major
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  const t = [m[12], m[13], m[14]];
  r[12] = -(r[0] * t[0] + r[4] * t[1] + r[8] * t[2]); r[13] = -(r[1] * t[0] + r[5] * t[1] + r[9] * t[2]);
  r[14] = -(r[2] * t[0] + r[6] * t[1] + r[10] * t[2]);
  return r;
};
const checkRigid = (m, what) => {
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    const d = m[a * 4] * m[b * 4] + m[a * 4 + 1] * m[b * 4 + 1] + m[a * 4 + 2] * m[b * 4 + 2];
    if (Math.abs(d - (a === b ? 1 : 0)) > 1e-6) throw Error('not a rigid placement: ' + what);
  }
};
let approx = 0, fromGlb = 0;
const meshes = new Map(); // part -> {positions (local), normals, indices, approx}
for (const m of parts) {
  const k = rep.get(m), node = placed[k], W = world.get(node);
  checkRigid(W, names[k]);
  const inv = invRigid(W);
  const o = objects.get(names[k]);
  let positions = [], normals = [], indices = [];
  if (o && o.faces.length >= 3) {
    const key = new Map();
    for (const [vi, ni] of o.faces) {
      const id = vi + ',' + ni;
      let at = key.get(id);
      if (at === undefined) {
        at = positions.length / 3; key.set(id, at);
        const x = o.v[vi * 3], y = o.v[vi * 3 + 1], z = o.v[vi * 3 + 2];
        positions.push(inv[0] * x + inv[4] * y + inv[8] * z + inv[12], inv[1] * x + inv[5] * y + inv[9] * z + inv[13],
          inv[2] * x + inv[6] * y + inv[10] * z + inv[14]);
        if (ni >= 0) { const a = o.vn[ni * 3], b = o.vn[ni * 3 + 1], c = o.vn[ni * 3 + 2];
          normals.push(inv[0] * a + inv[4] * b + inv[8] * c, inv[1] * a + inv[5] * b + inv[9] * c, inv[2] * a + inv[6] * b + inv[10] * c); }
        else normals.push(0, 0, 0);
      }
      indices.push(at);
    }
  } else {
    const g = glbMesh(m);
    if (g.indices.length >= 3) { ({ positions, normals, indices } = g); fromGlb++; }
  }
  let boxed = false;
  if (indices.length < 3) { // the part's box in its own frame, from the GLB mesh or its evaluated box
    const g = glbMesh(m);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], g.positions[i]); hi[i % 3] = Math.max(hi[i % 3], g.positions[i]); }
    if (!g.positions.length) { // evaluated box corners brought into the part's frame
      const { min, max } = bodies[k].bbox;
      for (let c = 0; c < 8; c++) { const x = c & 1 ? max[0] : min[0], y = c & 2 ? max[1] : min[1], z = c & 4 ? max[2] : min[2];
        const p = [inv[0] * x + inv[4] * y + inv[8] * z + inv[12], inv[1] * x + inv[5] * y + inv[9] * z + inv[13], inv[2] * x + inv[6] * y + inv[10] * z + inv[14]];
        for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], p[j]); hi[j] = Math.max(hi[j], p[j]); } }
    }
    for (let j = 0; j < 3; j++) if (hi[j] - lo[j] < 0.01) { const mid = (hi[j] + lo[j]) / 2; lo[j] = mid - 0.005; hi[j] = mid + 0.005; }
    positions = []; normals = []; indices = [];
    const faces = [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]];
    for (const [axis, sgn] of faces) {
      const base = positions.length / 3, u = (axis + 1) % 3, w = (axis + 2) % 3;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = [0, 0, 0]; p[axis] = sgn > 0 ? hi[axis] : lo[axis]; p[u] = a ? hi[u] : lo[u]; p[w] = b ? hi[w] : lo[w];
        positions.push(...p); const n = [0, 0, 0]; n[axis] = sgn; normals.push(...n);
      }
      indices.push(...(sgn > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
    }
    boxed = true; approx += byMesh.get(m).length;
  }
  const size = evalSize(k), cap = capFor(size, byMesh.get(m).length), error = errorFor(size);
  let reduced = false;
  if (!boxed && normals.some(x => x !== 0)) {
    // Simplified within its error: the exporter's vertices and normals stay, only fewer of them.
    // Vertices at one position with different normals are a CAD edge, which the simplifier keeps.
    const P = Float32Array.from(positions), before = indices.length;
    const [out] = MeshoptSimplifier.simplify(Uint32Array.from(indices), P, 3, 0, error, ['ErrorAbsolute']);
    if (out.length >= 3 && out.length < before) { indices = Array.from(out); reduced = true; }
  }
  if (!boxed && indices.length / 3 > cap) {
    // Over its share: welded (the CAD edges no longer hold it), simplified, normals recomputed with a
    // crease angle. A large part may stray four times as far, a small one a tenth of its size.
    const s = simplified(positions, indices, cap, Math.max(error * 4, size < 50 ? size / 10 : 0));
    if (s && s.indices.length < indices.length) { ({ positions, normals, indices } = s); reduced = true; }
  }
  meshes.set(m, { positions, normals, indices, boxed, reduced, step: Math.max((boxed ? size / 1000 : error) / 3, 1e-4) });
}
const reducedCount = [...meshes.values()].filter(x => x.reduced).length;
log('parts', parts.length, 'from GLB', fromGlb, 'boxed bodies', approx, 'simplified', reducedCount);

// 4. Encode.

const partList = [], posChunks = [], nrmChunks = [], idxChunks = [];
let vertices = 0, indexCount = 0, drawn = 0;
const partIndex = new Map();
for (const m of parts) {
  const { positions, normals, indices, boxed, step } = meshes.get(m);
  const n = positions.length / 3;
  // Vertex cache and fetch order: compresses better and draws faster.
  // reorderMesh reorders the triangles and renumbers their vertices in place.
  const ix = Uint32Array.from(indices);
  const [remap, unique] = MeshoptEncoder.reorderMesh(ix, true, true);
  const P = new Float32Array(unique * 3), N = new Float32Array(unique * 4);
  for (let v = 0; v < n; v++) { const to = remap[v]; if (to === 0xffffffff) continue;
    P.set(positions.slice(v * 3, v * 3 + 3), to * 3);
    let [a, b, c] = normals.slice(v * 3, v * 3 + 3); const l = Math.hypot(a, b, c) || 1; N.set([a / l, b / l, c / l, 0], to * 4); }
  const lo = [0, 1, 2].map(j => { let x = Infinity; for (let i = j; i < P.length; i += 3) x = Math.min(x, P[i]); return x; });
  const hi = [0, 1, 2].map(j => { let x = -Infinity; for (let i = j; i < P.length; i += 3) x = Math.max(x, P[i]); return x; });
  // A grid of a third of the part's error (coarser if the part is over 65,000 steps long), quantized
  // with exactly the corner and steps the header carries.
  const corner = lo.map(x => +x.toFixed(4));
  const grid = corner.map((l, j) => Number(Math.max((hi[j] - l) / 65000, step).toPrecision(6)));
  const Q = new Uint16Array(unique * 4);
  for (let v = 0; v < unique; v++) for (let j = 0; j < 3; j++)
    Q[v * 4 + j] = Math.min(65535, Math.max(0, Math.round((P[v * 3 + j] - corner[j]) / grid[j])));
  posChunks.push(Q);
  nrmChunks.push(MeshoptEncoder.encodeFilterOct(N, unique, 4, 8));
  idxChunks.push(ix);
  partIndex.set(m, partList.length);
  partList.push([unique, ix.length, ...corner, ...grid]);
  vertices += unique; indexCount += ix.length;
  drawn += ix.length / 3 * byMesh.get(m).length;
}
const concat = (chunks, bytes) => { const out = new Uint8Array(bytes); let o = 0;
  for (const c of chunks) { out.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), o); o += c.byteLength; } return out; };
const posBytes = concat(posChunks, vertices * 8), nrmBytes = concat(nrmChunks, vertices * 4);
const idxAll = new Uint32Array(indexCount); { let o = 0; for (const c of idxChunks) { idxAll.set(c, o); o += c.length; } }
// One index buffer for the index codec: each part's indices point at its own vertices in the whole list.
{ let o = 0, base = 0; for (let p = 0; p < partList.length; p++) { const [nv, ni] = partList[p];
  for (let i = 0; i < ni; i++) idxAll[o + i] += base; o += ni; base += nv; } }
const posBlock = MeshoptEncoder.encodeVertexBufferLevel(posBytes, vertices, 8, 2, 0);
const nrmBlock = MeshoptEncoder.encodeVertexBufferLevel(nrmBytes, vertices, 4, 2, 0);
const idxBlock = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idxAll.buffer), indexCount, 4);
// Placements: one matrix per distinct transform.
const matKey = new Map(), mats = [];
const rows = names.map((name, k) => {
  const node = placed[k], W = world.get(node), m = nodes[node].mesh;
  const f = [W[0], W[1], W[2], W[4], W[5], W[6], W[8], W[9], W[10], W[12], W[13], W[14]].map(x => Math.fround(x));
  const key = f.join(',');
  let at = matKey.get(key);
  if (at === undefined) { at = mats.length; matKey.set(key, at); mats.push(f); }
  return meshes.get(m).boxed ? [name, partIndex.get(m), at, 1] : [name, partIndex.get(m), at];
});
const matBlock = new Uint8Array(Float32Array.from(mats.flat()).buffer);
const header = Buffer.from(JSON.stringify({ v: 2, k: Number(idxArg), src, approx, vertices, indices: indexCount, matrices: mats.length,
  parts: partList, rows, blocks: [posBlock.length, nrmBlock.length, idxBlock.length, matBlock.length] }));
const pad = b => Buffer.concat([b, Buffer.alloc(-b.length % 4 & 3)]);
const len = Buffer.alloc(4); len.writeUInt32LE(header.length);
const blob = Buffer.concat([len, pad(header), pad(Buffer.from(posBlock)), pad(Buffer.from(nrmBlock)), pad(Buffer.from(idxBlock)), Buffer.from(matBlock)]);
const gz = gzipSync(blob, { level: 9 });
const preview = sha(gz);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, preview + '.bin'), gz);
const stats = { src, count: names.length, preview, meshBytes: gz.length, inflated: blob.length, markers: approx,
  parts: parts.length, vertices, uniqueTriangles: indexCount / 3, drawnTriangles: drawn, matrices: mats.length,
  blocks: { header: header.length, positions: posBlock.length, normals: nrmBlock.length, indices: idxBlock.length, matrices: matBlock.length },
  fromGlb, shaped: retry.length, chords: Object.fromEntries([...classes].map(([c, ms]) => [c, ms.length])), seconds: (Date.now() - t0) / 1000 };
console.log(JSON.stringify(stats));
if (!workArg) rmSync(work, { recursive: true, force: true });
