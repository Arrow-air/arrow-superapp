// The assembly overview's layers (v2): each section's distinct part bodies once, in their parts'
// frames, and one placement per body, so the six propulsion and CBC systems and the 1,222 fasteners
// are stored once. Display only: never design, comparison or measurement geometry.
//
// gzip( u32 header length | header JSON, padded to 4 | positions | normals | indices | matrices ), each
// block padded to 4. header: {v:2, k, src, approx, vertices, indices, matrices,
//   parts: [[vertices, indices, min x, y, z, step x, y, z]], rows: [[name, part, matrix(, 1)]],
//   blocks: [positions, normals, indices, matrices] (byte lengths)}
// positions: meshopt vertex codec, uint16 x4 (mm = min + q * step); normals: meshopt vertex codec,
// int8 x4 with the octahedral filter; indices: meshopt index codec, uint32, each part's pointing at
// its own vertices; matrices: float32 x12, column-major 3x4 in mm (rotation columns, translation).
// A row ending in 1 is a small part drawn as its box. Made by overview-build.mjs from the section's
// own package with the pinned SolidCraft CLI; the decoder ships with three (no download).
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type Row = [name: string, end: number, approx?: 1];
/** One section as a single indexed mesh: rows end at an exclusive index. Positions are 16-bit steps
 * from the section's centre (mm = origin + position * step, under 0.04 mm off for the whole aircraft),
 * half the memory of floats for a view that is never closer than 0.03 mm to the model anyway. */
export interface OverviewBatch {
  name: string; rows: Row[]; origin: [number, number, number]; step: number;
  positions: Int16Array; normals: Int8Array; index: Uint32Array;
}
export interface OverviewPin { src: string; count: number; preview: string; bytes: number; inflated: number; approx: number }

const isCount = (n: unknown, max = 2 ** 31): n is number => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) < max;
const fail = (why: string): never => { throw Error('Invalid overview: ' + why); };

interface Decoder {
  ready: Promise<void>;
  decodeVertexBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array, filter?: string): void;
  decodeIndexBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array): void;
}
const decoder = MeshoptDecoder as unknown as Decoder;

/** Decode an inflated layer whose digest, sizes and source were already checked against its pin. */
export async function decodeOverview(raw: ArrayBuffer, pin: OverviewPin, name: string): Promise<OverviewBatch> {
  const view = new DataView(raw);
  const length = view.getUint32(0, true);
  if (length > 8e6 || 4 + length > raw.byteLength) fail('header');
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, length)));
  const { parts, rows, blocks } = h;
  if (h.v !== 2 || h.src !== pin.src || h.approx !== pin.approx || !Array.isArray(rows) || rows.length !== pin.count ||
      !Array.isArray(parts) || !parts.length || !Array.isArray(blocks) || blocks.length !== 4 || !blocks.every(b => isCount(b)) ||
      !isCount(h.vertices) || !isCount(h.indices) || !isCount(h.matrices) || blocks[3] !== h.matrices * 48) fail('layout');
  let at = 4 + Math.ceil(length / 4) * 4;
  const block = (n: number) => { const b = new Uint8Array(raw, at, n); at += Math.ceil(n / 4) * 4; return b; };
  const [pos, nrm, idx] = [block(blocks[0]), block(blocks[1]), block(blocks[2])];
  if (at + blocks[3] !== raw.byteLength) fail('length');
  const matrices = new Float32Array(raw.slice(at, at + blocks[3]));
  // Each part's first vertex and first index, checked against the totals.
  const firstVertex: number[] = [], firstIndex: number[] = [];
  let nv = 0, ni = 0;
  for (const p of parts) {
    if (!Array.isArray(p) || p.length !== 8 || !isCount(p[0], 1 << 24) || !isCount(p[1], 1 << 26) || p[1] % 3 || !p[0] || !p[1] ||
        !p.slice(2).every(Number.isFinite)) fail('part');
    firstVertex.push(nv); firstIndex.push(ni); nv += p[0]; ni += p[1];
  }
  if (nv !== h.vertices || ni !== h.indices) fail('totals');
  await decoder.ready;
  const q = new Uint8Array(nv * 8), n = new Uint8Array(nv * 4), ix = new Uint8Array(ni * 4);
  decoder.decodeVertexBuffer(q, nv, 8, pos);
  decoder.decodeVertexBuffer(n, nv, 4, nrm, 'OCTAHEDRAL');
  decoder.decodeIndexBuffer(ix, ni, 4, idx);
  const Q = new Uint16Array(q.buffer), N = new Int8Array(n.buffer), I = new Uint32Array(ix.buffer);
  for (let p = 0; p < parts.length; p++) {
    const lo = firstVertex[p], hi = lo + parts[p][0];
    for (let i = firstIndex[p], end = i + parts[p][1]; i < end; i++) if (I[i] < lo || I[i] >= hi) fail('index');
  }
  // The section as drawn: every placement's vertices in assembly millimetres.
  let drawnVertices = 0, drawnIndices = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3 || r.length > 4 || typeof r[0] !== 'string' || !r[0] || seen.has(r[0]) ||
        !isCount(r[1], parts.length) || !isCount(r[2], h.matrices) || (r.length === 4 && r[3] !== 1)) fail('row');
    seen.add(r[0]);
    drawnVertices += parts[r[1]][0]; drawnIndices += parts[r[1]][1];
  }
  if (drawnVertices > 2 ** 26 || drawnIndices > 2 ** 28) fail('size');
  const M = matrices;
  if (!M.every(Number.isFinite)) fail('placement');
  // Each part's box in its own frame, then every placement's corners: the section's box.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const qmax = parts.map((p: number[], part: number) => {
    const top = [0, 0, 0];
    for (let k = firstVertex[part] * 4, end = k + p[0] * 4; k < end; k += 4)
      for (let j = 0; j < 3; j++) if (Q[k + j] > top[j]) top[j] = Q[k + j];
    return top;
  });
  for (const [, part, m] of rows as [string, number, number][]) {
    const p = parts[part], o = m * 12, t = qmax[part];
    for (let c = 0; c < 8; c++) {
      const x = p[2] + (c & 1 ? t[0] * p[5] : 0), y = p[3] + (c & 2 ? t[1] * p[6] : 0), z = p[4] + (c & 4 ? t[2] * p[7] : 0);
      for (let j = 0; j < 3; j++) {
        const w = M[o + j] * x + M[o + 3 + j] * y + M[o + 6 + j] * z + M[o + 9 + j];
        if (w < lo[j]) lo[j] = w;
        if (w > hi[j]) hi[j] = w;
      }
    }
  }
  const origin = lo.map((l, j) => (l + hi[j]) / 2) as [number, number, number];
  const half = Math.max(...hi.map((h, j) => h - origin[j]));
  if (!(half < 1e5)) fail('placement');
  const step = Math.max(half, 1) / 32000;
  const positions = new Int16Array(drawnVertices * 3), normals = new Int8Array(drawnVertices * 3);
  const index = new Uint32Array(drawnIndices), out: Row[] = [];
  const [ox, oy, oz] = origin;
  let v = 0, i = 0;
  for (const [body, part, m, approx] of rows as [string, number, number, 1?][]) {
    const [count, , x0, y0, z0, sx, sy, sz] = parts[part], o = m * 12;
    const first = firstVertex[part];
    for (let k = 0; k < count; k++) {
      const s = (first + k) * 4, x = x0 + Q[s] * sx, y = y0 + Q[s + 1] * sy, z = z0 + Q[s + 2] * sz;
      const a = N[s], b = N[s + 1], c = N[s + 2], d = (v + k) * 3;
      positions[d] = Math.round((M[o] * x + M[o + 3] * y + M[o + 6] * z + M[o + 9] - ox) / step);
      positions[d + 1] = Math.round((M[o + 1] * x + M[o + 4] * y + M[o + 7] * z + M[o + 10] - oy) / step);
      positions[d + 2] = Math.round((M[o + 2] * x + M[o + 5] * y + M[o + 8] * z + M[o + 11] - oz) / step);
      normals[d] = Math.round(M[o] * a + M[o + 3] * b + M[o + 6] * c);
      normals[d + 1] = Math.round(M[o + 1] * a + M[o + 4] * b + M[o + 7] * c);
      normals[d + 2] = Math.round(M[o + 2] * a + M[o + 5] * b + M[o + 8] * c);
    }
    for (let k = firstIndex[part], end = k + parts[part][1]; k < end; k++) index[i++] = v + I[k] - first;
    v += count;
    out.push(approx ? [body, i, 1] : [body, i]);
  }
  return { name, rows: out, origin, step, positions, normals, index };
}
