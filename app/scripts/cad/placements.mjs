// A Caribou section keeps its placements: the base's components, occurrences, body maps and
// assembly. One exception is "Make this one independent", made the way the editor makes it:
// a placement of a shared definition becomes a definition of its own, in the same parent,
// placed once at identity, holding a copy of the shared definition's bodies that a body
// transfer moved there by the old placement's exact transform. The geometry references and
// import stay as they were (lib.mjs sameGeometry). Nothing else in the layout may change.
// Mirrors check/verify.py independent_placements(); test/placements.test.mjs and
// check/test_linked.py run the same cases (test/fixtures/caribou-pt15/layout-cases.json).

export const LAYOUT = 'The linked component layout changed. Keep the original placements.';
export const COPY = 'An independent placement must be an unmoved copy of its linked part, in the same place. ' +
  'Make it with Make this one independent in the editor.';
const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const COMPONENT_KEYS = ['id', 'identification_color_index', 'name', 'parent'];
const COPY_KEYS = ['bodies', 'body_names', 'component', 'copy', 'copy_frames', 'id', 'name', 'param_names', 'suppressed', 'translate', 'type'];
const TRANSFER_KEYS = ['bodies', 'component', 'from', 'id', 'name', 'suppressed', 'to', 'transform', 'type'];
const MAX = 16;

// JSON equality: key order is irrelevant and -0 equals 0, as with Python's == on parsed JSON.
export function equal(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}
const keys = (o, allowed) => Object.keys(o).sort().join() === [...allowed].sort().join();
const fail = message => { throw Error(message); };
const check = (ok, message = COPY) => { if (!ok) fail(message); };

function byId(list) {
  check(Array.isArray(list), LAYOUT);
  const out = new Map();
  for (const x of list) {
    check(x && typeof x === 'object' && Number.isSafeInteger(x.id) && !out.has(x.id), LAYOUT);
    out.set(x.id, x);
  }
  return out;
}

// [[removed occurrence id, new component id]] for each placement made independent; throws otherwise.
export function independentPlacements(base, doc) {
  if (['assembly', 'body_components', 'body_offsets', 'components', 'occurrences'].every(k => equal(base[k], doc[k]))) return [];
  for (const k of ['body_offsets', 'body_components']) check(equal(base[k], doc[k]), LAYOUT);
  const ca = byId(base.components), cb = byId(doc.components);
  const oa = byId(base.occurrences), ob = byId(doc.occurrences);
  for (const [id, c] of ca) check(equal(cb.get(id), c), LAYOUT);
  for (const [id, o] of ob) if (oa.has(id)) check(equal(oa.get(id), o), LAYOUT);
  const removed = [...oa.values()].filter(o => !ob.has(o.id));
  const added = [...ob.values()].filter(o => !oa.has(o.id));
  const created = [...cb.values()].filter(c => !ca.has(c.id));
  check(removed.length > 0 && removed.length === added.length && removed.length === created.length && removed.length <= MAX, LAYOUT);
  const known = new Set(base.features.map(f => f?.id));
  const fresh = doc.features.filter(f => f && typeof f === 'object' && !known.has(f.id));
  const owners = base.body_components ?? {};
  const pairs = [], taken = new Set();
  for (const r of removed) {
    const shared = r.component;
    const bodies = Object.keys(owners).filter(n => owners[n] === shared).sort();
    // A placed definition with bodies and nothing placed inside it, still placed elsewhere.
    check(bodies.length && ![...oa.values()].some(o => o.parent === shared), LAYOUT);
    check([...ob.values()].some(o => o.component === shared), LAYOUT);
    const transfers = fresh.filter(f => f.type === 'body_transfer' && f.from === shared && equal(f.transform, r.transform) &&
      created.some(c => c.id === f.to && c.parent === r.parent));
    check(transfers.length === 1);
    const t = transfers[0], own = t.to, component = cb.get(own);
    check(!taken.has(own));
    taken.add(own);
    check(keys(component, COMPONENT_KEYS) && typeof component.name === 'string' && component.name.length > 0 && component.name.length <= 200);
    const places = added.filter(o => o.component === own);
    check(places.length === 1 && !added.some(o => o.parent === own));
    const n = places[0];
    check(keys(n, Object.keys(r)) && n.parent === r.parent && n.grounded === r.grounded && equal(n.transform, IDENTITY) &&
      typeof n.name === 'string' && n.name.length <= 200);
    check(keys(t, TRANSFER_KEYS) && t.component === own && t.suppressed === false && Array.isArray(t.bodies));
    // The copy: every body of the shared definition, unmoved, made just before the transfer.
    const copies = fresh.filter(f => f.type === 'move' && f.copy === true && equal(f.body_names, t.bodies));
    check(copies.length === 1);
    const c = copies[0];
    check(keys(c, COPY_KEYS) && c.component === shared && c.suppressed === false &&
      Array.isArray(c.bodies) && equal([...c.bodies].sort(), bodies) && c.body_names.length === bodies.length &&
      new Set(c.body_names).size === bodies.length && c.body_names.every(name => typeof name === 'string' && !Object.hasOwn(owners, name)) &&
      Array.isArray(c.copy_frames) && c.copy_frames.length === bodies.length && c.copy_frames.every(m => equal(m, IDENTITY)) &&
      equal(c.translate, ['0', '0', '0']) && doc.features.indexOf(c) < doc.features.indexOf(t));
    pairs.push([r.id, own]);
  }
  // The section's rigid groups lose the removed placements and nothing else.
  const gone = new Set(removed.map(r => r.id));
  const expected = structuredClone(base.assembly ?? null);
  for (const group of expected?.rigid_groups ?? []) group.members = group.members.filter(m => !gone.has(m));
  check(equal(expected, doc.assembly ?? null), LAYOUT);
  return pairs;
}
