// What a change may do to a Caribou section's layout: its components, placements (occurrences),
// body maps and assembly. Imported parts keep their definitions: the same components, body maps
// (body_components, body_offsets) and placements (parent, part, name, grounding); the geometry
// references and import stay as they were (lib.mjs sameGeometry). On top of that a change may
//   - move placements: any placement's transform may become another plain rigid one;
//   - add parts: new components, each with a name, a parent and at least one placement, whose
//     bodies the timeline builds (features); their color and part properties are free;
//   - add placements: of a new part, or another placement of an existing part with bodies of its
//     own (a 7th battery guide), anywhere in the section, never inside itself;
//   - make placements independent ("Make this one independent", made the way the editor makes it:
//     see independent() below);
//   - add joints that attach a new part or placement, and unlock a whole rigid group (SolidCraft
//     asks for Unlock Contents before it moves a part an imported group holds).
// New ids come from the base's next_id on, used once. Deleting parts or placements is refused.
// Mirrors check/verify.py layout_changes(); test/placements.test.mjs and check/test_linked.py run
// the same cases (test/fixtures/caribou-pt15/layout-cases.json). No imports: the desktop import
// (src/modules/cad/DesktopFile.ts) bundles this file too.

export const LAYOUT = 'Parts and placements can be added or moved, not deleted or rearranged. ' +
  'Keep the original placements.';
export const COPY = 'An independent placement must be an unmoved copy of its linked part, in the same place. ' +
  'Make it with Make this one independent in the editor.';
export const BODY_MAPS = 'Imported bodies keep their parts and STEP offsets (body_components and body_offsets).';
export const KEEP_PART = 'Existing parts keep their names, parents and properties. Change a part with features instead.';
export const MOVE_ONLY = 'An existing placement can only move: keep its part, parent, name and grounding.';
export const RIGID = 'A placement must be a plain move and turn (no scale, mirror or shear) within 100 m of the origin.';
export const NEW_PART = 'A new part needs a name of up to 200 characters, a parent in this section and a placement. ' +
  'Make it with New Component in the editor.';
export const NEW_PLACEMENT = 'A new placement must place a new part, or an existing part with its own bodies, in this section. ' +
  'Use New Component or Copy in the editor.';
export const REFERENCE = 'New parts and joints can\'t name files, links or stored geometry.';
export const FRESH = 'New parts, placements and joints need ids of their own, from the section\'s next_id on.';
export const NESTING = 'A part can\'t be placed inside itself or more than 64 levels deep.';
export const ASSEMBLY = 'The assembly can gain joints for new parts and lose a whole rigid group (Unlock Contents). ' +
  'Nothing else in it can change.';
export const JOINT = 'A new joint must attach a new part or placement to placements in this section.';
export const LIMITS = 'At most 64 new parts, 256 new placements, 256 new joints and 16 independent placements in one change.';

const MAX_PARTS = 64, MAX_PLACEMENTS = 256, MAX_JOINTS = 256, MAX_INDEPENDENT = 16, MAX_DEPTH = 64;
const MAX_TRANSLATION = 100_000; // mm
export const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const LAYOUT_KEYS = ['assembly', 'body_components', 'body_offsets', 'components', 'occurrences'];
const COMPONENT_KEYS = ['id', 'identification_color_index', 'name', 'parent'];
const PART_EXTRAS = ['identification_color', 'metadata', 'properties']; // Set Color and part properties
const PLACEMENT_KEYS = ['component', 'grounded', 'id', 'name', 'parent', 'transform'];
const COPY_KEYS = ['bodies', 'body_names', 'component', 'copy', 'copy_frames', 'id', 'name', 'param_names', 'suppressed', 'translate', 'type'];
const TRANSFER_KEYS = ['bodies', 'component', 'from', 'id', 'name', 'suppressed', 'to', 'transform', 'type'];
const CORRECTION_KEYS = ['angle', 'bodies', 'component', 'id', 'name', 'origin', 'param_names', 'rotate_axis', 'suppressed', 'translate', 'type'];
const REFERENCE_KEYS = new Set(['file', 'step', 'records', 'link_faces', 'links', 'link', 'linked']);

// JSON equality: key order is irrelevant and -0 equals 0, as with Python's == on parsed JSON.
export function equal(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}
const keys = (o, allowed) => {
  const a = Object.keys(o).sort(), b = [...allowed].sort();
  return a.length === b.length && a.every((k, i) => k === b[i]);
};
const fail = message => { throw Error(message); };
const check = (ok, message = COPY) => { if (!ok) fail(message); };
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = Number.isSafeInteger;
const number = v => typeof v === 'number' && Number.isFinite(v);
// Python's len(): code points, not UTF-16 units.
const length = s => [...s].length;

// A placement transform as SolidCraft writes it: 4 columns of 4 numbers, the translation last, a
// rotation with no mirror, scale or shear (to 1e-9) and a translation within MAX_TRANSLATION mm.
export function rigid(t) {
  if (!Array.isArray(t) || t.length !== 4 || !t.every(c => Array.isArray(c) && c.length === 4 && c.every(number))) return false;
  if ([0, 1, 2].some(c => t[c][3] !== 0) || t[3][3] !== 1 || t[3].slice(0, 3).some(v => Math.abs(v) > MAX_TRANSLATION)) return false;
  const r = t.slice(0, 3).map(c => c.slice(0, 3));
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      if (Math.abs(r[i][0] * r[j][0] + r[i][1] * r[j][1] + r[i][2] * r[j][2] - (i === j ? 1 : 0)) > 1e-9) return false;
  const det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) +
    r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
  return det > 0;
}

// Whether JSON names a file, a link or stored geometry: a key as lib.mjs sectionRefs() and
// design-links.mjs read them, or a blobs/ path.
function references(value) {
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === 'string' && v.startsWith('blobs/')) return true;
    if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (isObject(v)) {
      if (Object.keys(v).some(k => REFERENCE_KEYS.has(k) || k.endsWith('_blob'))) return true;
      for (const x of Object.values(v)) stack.push(x);
    }
  }
  return false;
}

// Part properties as SolidCraft saves them: up to 256 names, each with its text.
const textMap = v => isObject(v) && Object.keys(v).length <= 256 &&
  Object.entries(v).every(([k, x]) => k.length > 0 && length(k) <= 128 && typeof x === 'string' && length(x) <= 4096);

function byId(list, message = LAYOUT) {
  check(Array.isArray(list), message);
  const out = new Map();
  for (const x of list) {
    check(isObject(x) && integer(x.id) && !out.has(x.id), message);
    out.set(x.id, x);
  }
  return out;
}

// Every placed component sits under the design (0) without a cycle, at most MAX_DEPTH deep.
function nesting(occurrences) {
  const parents = new Map();
  for (const o of occurrences.values()) {
    check(integer(o.component) && integer(o.parent), LAYOUT);
    if (!parents.has(o.component)) parents.set(o.component, new Set());
    parents.get(o.component).add(o.parent);
  }
  const depth = new Map([[0, 0]]);
  const level = (component, trail) => {
    if (!depth.has(component)) {
      check(parents.has(component) && !trail.has(component) && trail.size < MAX_DEPTH, NESTING);
      const inner = new Set([...trail, component]);
      depth.set(component, 1 + Math.max(...[...parents.get(component)].map(p => level(p, inner))));
      check(depth.get(component) <= MAX_DEPTH, NESTING);
    }
    return depth.get(component);
  };
  for (const component of parents.keys()) level(component, new Set());
}

// solid.move saves a matrix as local axis/angle, origin and translation. In a transformed
// parent the mm values are constant linear combinations, e.g. "-1 * (780 mm) + 5 mm".
// Read only that bounded syntax, never parameters or arbitrary SolidCraft expressions.
function millimetres(value) {
  if (typeof value !== 'string' || value.length > 512) return NaN;
  const terms = value.replaceAll(' - ', ' + -').split(' + ');
  if (terms.length > 4) return NaN;
  let sum = 0;
  for (const term of terms) {
    const m = /^(?:(-?\d+(?:\.\d+)?) mm|(?:(-?\d+(?:\.\d+)?) \* )?\((-?\d+(?:\.\d+)?) mm\))$/.exec(term);
    if (!m) return NaN;
    sum += m[1] === undefined ? Number(m[2] ?? 1) * Number(m[3]) : Number(m[1]);
  }
  return sum;
}

// For transfer T and STEP offset O the bridge's old world-space fix is W O W^-1.
// SolidCraft stores the move M in the new part's coordinates (the parent cancels):
// M T must equal T O. Only this axis-angle reconstruction needs floating-point tolerance;
// copy frames and transfers are always compared exactly.
function restoresOffset(f, t, offset) {
  if (!isObject(f) || f.type !== 'move' || f.copy === true || f.suppressed !== false ||
      !equal(f.component, t.to) || !equal(f.bodies, t.bodies) ||
      ![f.translate, f.origin, f.rotate_axis].every(v => Array.isArray(v) && v.length === 3) ||
      !f.rotate_axis.every(number) || typeof f.angle !== 'string' || !/^-?\d+(?:\.\d+)? rad$/.test(f.angle)) return false;
  const origin = f.origin.map(millimetres), delta = f.translate.map(millimetres);
  const [x, y, z] = f.rotate_axis, angle = Number(f.angle.slice(0, -4));
  if (Math.abs(x*x + y*y + z*z - 1) > 1e-9 || Math.abs(angle) > Math.PI) return false;
  const c = Math.cos(angle), s = Math.sin(angle), d = 1 - c;
  const rotation = [[c+x*x*d, x*y*d-z*s, x*z*d+y*s],
    [y*x*d+z*s, c+y*y*d, y*z*d-x*s], [z*x*d-y*s, z*y*d+x*s, c+z*z*d]];
  return t.transform.every((col, i) => rotation.every((row, j) => {
    const actual = row.reduce((v, a, k) => v + a * (col[k] - col[3] * origin[k]), 0) + col[3] * (origin[j] + delta[j]);
    const expected = offset[i].reduce((v, a, k) => v + a * t.transform[k][j], 0);
    return Math.abs(actual - expected) <= 1e-9;
  }));
}

function copyFrames(base, doc, c, t, fresh) {
  const offsets = base.body_offsets ?? {};
  check(isObject(offsets) && rigid(t.transform));
  // Pair by the copy's source order, NOT the sorted coverage list or the new names.
  const frames = c.bodies.map(name => Object.hasOwn(offsets, name) ? offsets[name] : IDENTITY);
  check(frames.every(rigid));
  const at = doc.features.indexOf(t);
  check(doc.features.indexOf(c) + 1 === at);
  const native = equal(c.copy_frames, frames);
  const shared = frames.every(m => equal(m, frames[0]));
  if (!shared || equal(frames[0], IDENTITY)) return check(native);

  // A resaved old file still has identity frames and a separate, common correction.
  // Recognize the generated sequence, not its names or the release that last saved it.
  const fix = doc.features[at + 1];
  if (!native) {
    check(c.copy_frames.every(m => equal(m, IDENTITY)));
    // Pre-0.68 (format 95) also allowed a bare pair as the final layout operation.
    if (doc.format === 'solidcraft/95' && at + 1 === doc.features.length) return;
    check(fresh.includes(fix) && keys(fix, CORRECTION_KEYS) && restoresOffset(fix, t, frames[0]));
  }
  // Do not apply the same correction twice. Later edits and placement moves are free.
  check(!restoresOffset(native ? fix : doc.features[at + 2], t, frames[0]));
}

// [[removed occurrence, new component, its placement]] for each placement made independent; throws
// otherwise. Each removed placement of a shared definition became a definition of its own, the way
// the editor's Make this one independent makes it: in the same parent, placed once, holding a copy
// of every body of the shared definition, unmoved, that a body transfer moved there by the old
// placement's exact transform. The new placement may move afterwards, like any other.
function independent(base, doc, removed, created, added) {
  const known = new Set(base.features.map(f => f?.id));
  const fresh = doc.features.filter(f => isObject(f) && !known.has(f.id));
  const owners = base.body_components ?? {};
  const before = byId(base.occurrences), after = byId(doc.occurrences);
  const out = [], taken = new Set();
  for (const r of removed) {
    const shared = r.component;
    const bodies = Object.keys(owners).filter(n => equal(owners[n], shared)).sort();
    // A placed definition with bodies and nothing placed inside it, still placed elsewhere.
    check(bodies.length && ![...before.values()].some(o => equal(o.parent, shared)), LAYOUT);
    check([...after.values()].some(o => equal(o.component, shared)), LAYOUT);
    const made = fresh.filter(f => f.type === 'body_transfer' && equal(f.from, shared));
    check(made.length, LAYOUT); // nothing came out of it: the placement was deleted
    const transfers = made.filter(f => equal(f.transform, r.transform) && integer(f.to) && created.has(f.to) &&
      equal(created.get(f.to).parent, r.parent));
    check(transfers.length === 1);
    const t = transfers[0], own = t.to, component = created.get(own);
    check(!taken.has(own));
    taken.add(own);
    check(keys(component, COMPONENT_KEYS) && typeof component.name === 'string' && component.name.length > 0 &&
      length(component.name) <= 200);
    const places = [...added.values()].filter(o => equal(o.component, own));
    check(places.length === 1 && ![...added.values()].some(o => equal(o.parent, own)));
    const n = places[0];
    check(keys(n, Object.keys(r)) && equal(n.parent, r.parent) && equal(n.grounded, r.grounded) && rigid(n.transform) &&
      typeof n.name === 'string' && length(n.name) <= 200);
    check(keys(t, TRANSFER_KEYS) && equal(t.component, own) && t.suppressed === false && Array.isArray(t.bodies));
    // The copy: every body of the shared definition, unmoved, made just before the transfer.
    const copies = fresh.filter(f => f.type === 'move' && f.copy === true && equal(f.body_names, t.bodies));
    check(copies.length === 1);
    const c = copies[0];
    check(keys(c, COPY_KEYS) && equal(c.component, shared) && c.suppressed === false &&
      Array.isArray(c.bodies) && c.bodies.every(x => typeof x === 'string') && equal([...c.bodies].sort(), bodies) &&
      c.body_names.length === bodies.length && new Set(c.body_names).size === bodies.length &&
      c.body_names.every(name => typeof name === 'string' && !Object.hasOwn(owners, name)) &&
      Array.isArray(c.copy_frames) && c.copy_frames.length === bodies.length && equal(c.translate, ['0', '0', '0']));
    copyFrames(base, doc, c, t, fresh);
    out.push([r.id, own, n.id]);
  }
  return out;
}

function assemblyOf(doc) {
  const a = doc.assembly;
  check(a === undefined || a === null || isObject(a), ASSEMBLY);
  return a ?? {};
}
// An assembly without its rigid groups and joints.
const settings = a => Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'rigid_groups' && k !== 'joints'));

// What a change does to the section's layout; throws a message naming what to keep. Returns
// {independent: [[removed occurrence, new component]], parts: [component ids], placements:
// [occurrence ids], moved: [occurrence ids], unlocked: [rigid group ids], joints: [joint ids]},
// ids in order.
export function layoutChanges(base, doc) {
  const changes = { independent: [], parts: [], placements: [], moved: [], unlocked: [], joints: [] };
  if (LAYOUT_KEYS.every(k => equal(base[k] ?? null, doc[k] ?? null))) return changes;
  check(['body_components', 'body_offsets'].every(k => equal(base[k] ?? null, doc[k] ?? null)), BODY_MAPS);
  const ca = byId(base.components), cb = byId(doc.components);
  const oa = byId(base.occurrences), ob = byId(doc.occurrences);
  check([...ca.keys()].every(id => cb.has(id)), LAYOUT);
  check([...ca].every(([id, c]) => equal(cb.get(id), c)), KEEP_PART);
  for (const [id, o] of ob) {
    if (!oa.has(id)) continue;
    const r = oa.get(id);
    check(keys(o, Object.keys(r)) && Object.keys(o).every(k => k === 'transform' || equal(o[k], r[k])), MOVE_ONLY);
    if (!equal(o.transform, r.transform)) {
      check(rigid(o.transform), RIGID);
      changes.moved.push(id);
    }
  }
  const removed = [...oa.values()].filter(o => !ob.has(o.id));
  const added = new Map([...ob].filter(([id]) => !oa.has(id)));
  const created = new Map([...cb].filter(([id]) => !ca.has(id)));
  check(removed.length <= MAX_INDEPENDENT, LIMITS);
  for (const [r, own, place] of independent(base, doc, removed, created, added)) {
    changes.independent.push([r, own]);
    if (!equal(added.get(place).transform, IDENTITY)) changes.moved.push(place);
    created.delete(own);
    added.delete(place);
  }
  check(created.size <= MAX_PARTS && added.size <= MAX_PLACEMENTS, LIMITS);

  const definitions = new Set(Object.values(base.body_components ?? {}).filter(integer));
  for (const [id, c] of created) {
    const own = Object.keys(c);
    check(COMPONENT_KEYS.every(k => own.includes(k)) && own.every(k => COMPONENT_KEYS.includes(k) || PART_EXTRAS.includes(k)), NEW_PART);
    check(!references(c), REFERENCE);
    check(typeof c.name === 'string' && c.name.length > 0 && length(c.name) <= 200 &&
      Number.isInteger(c.identification_color_index) && c.identification_color_index >= 0 && c.identification_color_index <= 1e6 &&
      integer(c.parent) && c.parent !== id && (c.parent === 0 || cb.has(c.parent)) &&
      [...added.values()].some(o => equal(o.component, id)), NEW_PART);
    const color = c.identification_color ?? [0, 0, 0];
    check(Array.isArray(color) && color.length === 3 && color.every(v => number(v) && v >= 0 && v <= 255) &&
      ['metadata', 'properties'].every(k => !Object.hasOwn(c, k) || textMap(c[k])), NEW_PART);
  }
  // A chain of new parents ends in the section's own components.
  for (const id of created.keys())
    for (let at = id, steps = 0; created.has(at); at = created.get(at).parent, steps++) check(steps < MAX_DEPTH, NESTING);
  for (const o of added.values()) {
    check(keys(o, PLACEMENT_KEYS) && integer(o.component) && integer(o.parent) &&
      (created.has(o.component) || definitions.has(o.component)) && (o.parent === 0 || cb.has(o.parent)) &&
      typeof o.grounded === 'boolean' && typeof o.name === 'string' && length(o.name) <= 200, NEW_PLACEMENT);
    check(rigid(o.transform), RIGID);
  }
  nesting(ob);

  const aa = assemblyOf(base), ab = assemblyOf(doc);
  check(equal(settings(aa), settings(ab)), ASSEMBLY);
  const gone = new Set(removed.map(r => r.id));
  const ga = byId(aa.rigid_groups ?? [], ASSEMBLY), gb = byId(ab.rigid_groups ?? [], ASSEMBLY);
  check([...gb.keys()].every(id => ga.has(id)) && equal([...ga.keys()].filter(id => gb.has(id)), [...gb.keys()]), ASSEMBLY);
  for (const [id, group] of ga) {
    if (!gb.has(id)) { changes.unlocked.push(id); continue; } // Unlock Contents
    // Make this one independent takes the old placement out of its group.
    const expected = { ...group, members: (group.members ?? []).filter(m => !gone.has(m)) };
    check(equal(gb.get(id), expected), ASSEMBLY);
  }
  const ja = byId(aa.joints ?? [], ASSEMBLY), jb = byId(ab.joints ?? [], ASSEMBLY);
  check([...ja].every(([id, j]) => jb.has(id) && equal(jb.get(id), j)), ASSEMBLY);
  const joints = new Map([...jb].filter(([id]) => !ja.has(id)));
  check(joints.size <= MAX_JOINTS, LIMITS);
  const fresh = new Set([...ob.keys()].filter(id => !oa.has(id)));
  for (const j of joints.values()) {
    check(!references(j), REFERENCE);
    const sides = [j.a, j.b];
    check(typeof j.name === 'string' && length(j.name) <= 200 && typeof j.kind === 'string' &&
      sides.every(s => isObject(s) && integer(s.occurrence) && ob.has(s.occurrence) && Array.isArray(s.inside ?? []) &&
        (s.inside ?? []).every(x => integer(x) && ob.has(x))) &&
      sides.some(s => fresh.has(s.occurrence)), JOINT);
  }

  // SolidCraft numbers everything from one counter: each new id is fresh and used once.
  const ids = [...doc.features.filter(isObject).map(f => f.id), ...cb.keys(), ...ob.keys(), ...gb.keys(), ...jb.keys()];
  const start = base.next_id;
  const made = [...[...cb.keys()].filter(id => !ca.has(id)), ...fresh, ...joints.keys()];
  check(new Set(ids).size === ids.length && made.every(id => id > 0 && (!integer(start) || id >= start)), FRESH);

  const order = list => list.sort((a, b) => a - b);
  return { independent: changes.independent, parts: order([...created.keys()]), placements: order([...added.keys()]),
    moved: order(changes.moved), unlocked: order(changes.unlocked), joints: order([...joints.keys()]) };
}
