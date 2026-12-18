// Shared GitHub and CAD agent document validation. No credentials in documents.
import { createHash } from 'node:crypto';
import { BODY_MAPS, findLinks } from './design-links.mjs';
import { checkFormat, formatNumber, supportedFormats } from './solidcraft.mjs';

export const GITHUB_REPOS = new Map([
  ['quiver', 'Arrow-air/project-quiver'],
  ['longshot', 'Arrow-air/project-longshot'],
  ['caribou', 'Arrow-air/project-caribou'],
]);
export const GITHUB_PROJECTS = [...GITHUB_REPOS.keys()];
export const HASHED_PROJECTS = new Set(['caribou']);
// Caribou PT1.5 sections people can propose changes to through Arrow. Each must also exist at the
// proposal's base commit: the landing gear only once it is on project-caribou main, 'longshot'
// (section 10, taken out on 18 Dec) only while a revision still has it (releases.ts).
export const CARIBOU_SECTIONS = ['frame', 'mounts-and-guides', 'landing-gear',
  'propulsion', 'power', 'avionics', 'sensors', 'harness', 'fasteners', 'longshot'];
// Where each repository keeps its Shared CAD sections. New designs go in the first folder;
// older revisions may hold a section in a later one. Caribou keeps one folder per prototype
// iteration, so its PT1.5 sections live in pt1.5/cad/. They sat at the root before that.
export const CAD_FOLDERS = new Map([
  ['quiver', ['cad/solidcraft/']],
  ['longshot', ['cad/solidcraft/']],
  ['caribou', ['pt1.5/cad/solidcraft/', 'cad/solidcraft/']],
]);
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

export class SaCadError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'SaCadError';
    this.code = code;
    Object.assign(this, extra);
  }
  toJSON() {
    const out = { code: this.code, message: this.message };
    for (const k of ['status', 'pg_code', 'details', 'hint', 'current_head_id']) if (this[k] != null) out[k] = this[k];
    return out;
  }
}

const bad = (msg) => new SaCadError('invalid_argument', msg);
export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

export function githubProject(v) {
  if (!GITHUB_REPOS.has(v)) throw bad(`project must be one of: ${GITHUB_PROJECTS.join(', ')}`);
  return v;
}

export function text(v, field, { max, allowEmpty = false } = {}) {
  if (typeof v !== 'string') throw bad(`${field} must be a string`);
  if (!allowEmpty && !v.trim()) throw bad(`${field} must not be empty`);
  if (max && v.length > max) throw bad(`${field} is longer than ${max} characters`);
  if (!v.isWellFormed() || v.includes('\u0000')) throw bad(`${field} contains invalid characters`);
  return v;
}

// A document is SolidCraft's export text: a nonempty JSON object serialized once, kept byte for byte.
export function checkDocument(doc, field = 'document', make = bad) {
  if (typeof doc !== 'string') throw make(`${field} must be a string (SolidCraft export text), not ${doc === null ? 'null' : typeof doc}`);
  if (!doc.length) throw make(`${field} is empty`);
  const bytes = Buffer.byteLength(doc, 'utf8');
  if (bytes > MAX_DOCUMENT_BYTES) throw make(`${field} is ${bytes} bytes; the limit is ${MAX_DOCUMENT_BYTES} (8 MiB)`);
  if (!doc.isWellFormed()) throw make(`${field} is not valid Unicode`);
  if (doc.includes('\u0000')) throw make(`${field} contains a NUL character`);
  if (doc.charCodeAt(0) === 0xfeff) throw make(`${field} starts with a byte-order mark; save it without one`);
  let parsed;
  try { parsed = JSON.parse(doc); } catch (e) { throw make(`${field} is not valid JSON (${e.message.slice(0, 200)})`); }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw make(`${field} must be a JSON object${typeof parsed === 'string' ? ' (it looks serialized twice)' : ''}`);
  }
  return { bytes, sha256: sha256(doc) };
}

// Exact text replacements, applied in order. Each old_text must occur exactly once, so every
// other byte of the document stays as it was (agents retyping whole documents drift: escapes,
// trailing newlines).
export function applyEdits(doc, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 500) throw bad('edits must be a non-empty array (max 500)');
  let out = doc;
  edits.forEach((e, i) => {
    if (!e || typeof e !== 'object' || typeof e.old_text !== 'string' || typeof e.new_text !== 'string' || !e.old_text) {
      throw bad(`edits[${i}] needs old_text (non-empty) and new_text strings`);
    }
    const extra = Object.keys(e).filter((k) => k !== 'old_text' && k !== 'new_text');
    if (extra.length) throw bad(`edits[${i}] has unexpected keys: ${extra.join(', ')}`);
    const at = out.indexOf(e.old_text);
    if (at < 0) throw bad(`edits[${i}].old_text is not in the document; copy it exactly, escapes and spacing included`);
    if (out.indexOf(e.old_text, at + 1) >= 0) throw bad(`edits[${i}].old_text occurs more than once; include more surrounding text`);
    out = out.slice(0, at) + e.new_text + out.slice(at + e.old_text.length);
  });
  return out;
}

// ---- hash-referenced sections (Caribou) ----
// One section per <CAD folder>/<slug>.json: standard SolidCraft JSON whose imported geometry is
// kept outside Git as immutable blobs named by SHA-256. An import feature keeps step "" and records
// null and names its geometry with step_blob (and optionally records_blob). No design links and no
// other file references anywhere. Matches scripts/cad/pack.py refs(), stricter where noted in
// README.md. Returns the set of geometry references and each import's geometry identity.
// Any format the pinned SolidCraft can open is accepted (solidcraft.mjs). What counts as a link is
// design-links.mjs, which the editor's Review draft and the desktop import share.
const BLOB_REF = { step_blob: /^blobs\/[0-9a-f]{64}\.step$/, records_blob: /^blobs\/[0-9a-f]{64}\.records$/ };
// requested_body_names: SolidCraft's own record of imported bodies renamed (the 17 Dec frame names its
// adapter solids after their part number); names only, walked like the rest.
const IMPORT_KEYS = new Set(['type', 'id', 'name', 'suppressed', 'file', 'step', 'step_blob', 'records', 'records_blob',
  'body_names', 'requested_body_names', 'component', 'components', 'made_component', 'skip', 'link_faces']);
const CHECKED = new Set(['file', 'step', 'step_blob', 'records', 'records_blob']);
const IMPORT_ONLY = new Set(['file', 'step_blob', 'records_blob', 'link_faces']);
const PROTO_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const IMPORT_FILE = /^(?![.\s])[^/\\:\u0000-\u001f\u007f]{1,200}\.(?:step|stp|sc)$/i;

export function sectionRefs(doc, make = bad, label = 'document') {
  const fail = (where, msg) => make(`${label}${where ? ` ${where.slice(0, 120)}` : ''}: ${msg}`);
  let d;
  try { d = typeof doc === 'string' ? JSON.parse(doc) : doc; } catch { throw fail('', 'is not valid JSON'); }
  if (!d || typeof d !== 'object' || Array.isArray(d) || formatNumber(d.format) === null || !Array.isArray(d.features) || !Array.isArray(d.params)) {
    throw fail('', `must be SolidCraft JSON (format ${supportedFormats()}) with features and params arrays`);
  }
  checkFormat(d.format, label, make); // saved by a newer SolidCraft than Arrow runs: name both releases
  const [link] = findLinks(d);
  if (link) throw fail(link.path, 'design links are not supported');
  const refs = new Set();
  const imports = new Map();
  // Everything outside an import's own reference fields: no references or file names.
  const walk = (root, at, keyed = true) => {
    const stack = [[root, at, 0, keyed]];
    while (stack.length) {
      const [v, where, depth, checkKeys] = stack.pop();
      if (depth > 256) throw fail(where, 'is nested too deeply');
      if (typeof v === 'string') {
        if (v.startsWith('blobs/')) throw fail(where, 'geometry references belong only in an import feature\'s step_blob or records_blob');
      } else if (Array.isArray(v)) {
        v.forEach((x, i) => stack.push([x, `${where}[${i}]`, depth + 1, true]));
      } else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          const path = where ? `${where}.${k}` : k;
          if (PROTO_KEYS.has(k)) throw fail(path, 'unsupported key');
          if (checkKeys && (IMPORT_ONLY.has(k) || k.endsWith('_blob'))) throw fail(path, 'file and geometry references are only supported on import features');
          stack.push([x, path, depth + 1, true]);
        }
      }
    }
  };
  d.features.forEach((f, i) => {
    const at = `features[${i}]`;
    if (!f || typeof f !== 'object' || f.type !== 'import') return walk(f, at);
    const no = (msg) => fail(`${at} (import ${String(f.id).slice(0, 20)})`, msg);
    const extra = Object.keys(f).find((k) => !IMPORT_KEYS.has(k));
    if (extra !== undefined) throw no(`unsupported field "${extra.slice(0, 60)}" (links and other file references are refused)`);
    if (!Number.isSafeInteger(f.id) || imports.has(f.id)) throw no('needs its own integer id');
    if (f.step !== '') throw no('step must be an empty string; the geometry is in step_blob');
    if ('records' in f && f.records !== null) throw no('records must be null; the geometry is in records_blob');
    if (!('step_blob' in f)) throw no('needs step_blob (records_blob is optional)');
    for (const k of ['step_blob', 'records_blob']) {
      if (!(k in f)) continue;
      if (typeof f[k] !== 'string' || !BLOB_REF[k].test(f[k])) throw no(`${k} must be blobs/<64 lowercase hex>.${k === 'step_blob' ? 'step' : 'records'}`);
      refs.add(f[k]);
    }
    if (typeof f.file !== 'string' || !f.file.isWellFormed() || !IMPORT_FILE.test(f.file)) throw no('file must be a plain .step, .stp or .sc file name, not a path');
    imports.set(f.id, JSON.stringify([f.step_blob ?? null, f.records_blob ?? null, f.file, f.link_faces ?? null]));
    for (const [k, x] of Object.entries(f)) if (!CHECKED.has(k)) walk(x, `${at}.${k}`);
  });
  for (const [k, x] of Object.entries(d)) {
    if (k === 'features') continue;
    if (PROTO_KEYS.has(k)) throw fail(k, 'unsupported key');
    if (IMPORT_ONLY.has(k) || k.endsWith('_blob')) throw fail(k, 'file and geometry references are only supported on import features');
    walk(x, k, !BODY_MAPS.has(k));
  }
  return { refs, imports };
}

// Same geometry references and import IDs. Even when the same geometry occurs more than
// once, each import keeps its own references, file name and face names.
export function sameGeometry(before, after, make = bad, labels = ['base section', 'document']) {
  const a = sectionRefs(before, make, labels[0]);
  const b = sectionRefs(after, make, labels[1]);
  const added = [...b.refs].filter((r) => !a.refs.has(r));
  const dropped = [...a.refs].filter((r) => !b.refs.has(r));
  if (added.length || dropped.length) {
    const say = (verb, r) => r.length ? `${verb} ${r[0]}${r.length > 1 ? ` (+${r.length - 1} more)` : ''}` : '';
    const what = [say('adds', added), say('drops', dropped)].filter(Boolean).join(' and ');
    throw make(`${labels[1]} ${what}; changes must keep the base section's geometry references`);
  }
  if (a.imports.size !== b.imports.size || [...a.imports.keys()].some(id => !b.imports.has(id))) {
    throw make(`${labels[1]} must keep the base section's import IDs; adding, removing or renumbering imports is not supported`);
  }
  for (const [id, v] of b.imports) {
    if (a.imports.get(id) !== v) {
      throw make(`${labels[1]} changes import ${id}'s step_blob, records_blob, file or link_faces; imported geometry is immutable`);
    }
  }
  return { refs: b.refs.size, imports: b.imports.size };
}

// Decodes a file's bytes as strict UTF-8, keeping a BOM so checkDocument can report it.
export function decodeUtf8(buf, label) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf); }
  catch { throw bad(`${label} is not valid UTF-8`); }
}
