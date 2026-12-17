// Links in a SolidCraft design, by the rule Arrow's checker applies to Caribou sections: a key
// "links", "link" or "linked" that holds anything. lib.mjs sectionRefs() refuses such a section
// with "design links are not supported" using findLinks() below, and check/verify.py parse()
// refuses the same sections ("External references are not supported."). The editor's Review draft
// and the desktop import use this file too, so they find what the checker would refuse first and
// can tell sketch links, which Break Link turns into plain lines, from everything else.
//
// What a sketch link looks like: a sketch made on a face gets that face's edges projected into it
// (SolidCraft's "Project face edges into new sketches", on by default). SolidCraft saves them in
// the sketch feature as features[i].sketch.links ([{id: "j1", ...}]) and marks each projected
// curve and point with link: "j1". Break Link removes both and keeps the lines where they are.
//
// No imports: Node runs this file as it is and the app bundles it (types: design-links.d.mts).
// test/design-links.test.mjs and check/test_verify.py check it on the same SolidCraft drafts.

const LINK_KEYS = new Set(['links', 'link', 'linked']);
// Top-level maps keyed by body name. A body may be called anything, so their own keys are names.
export const BODY_MAPS = new Set(['body_components', 'body_offsets', 'materials', 'file_materials']);
// An import's own reference fields, which sectionRefs checks itself (an import holds no links).
const IMPORT_REFS = new Set(['file', 'step', 'step_blob', 'records', 'records_blob']);
const MAX_DEPTH = 256;

const isEmpty = (v) => v === null || v === false || v === '' || (typeof v === 'object' && !Object.keys(v).length);
export const isLink = (key, value) => LINK_KEYS.has(key) && !isEmpty(value);

// Every link in a parsed design, in the order sectionRefs meets them: [{path, feature}], with
// feature the index in features of the timeline step that holds it (undefined outside the
// timeline). An import feature's own keys are left to sectionRefs, which refuses unknown ones;
// everything inside them is searched. Deeper than sectionRefs reads (it refuses that) is not.
export function findLinks(doc) {
  const found = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return found;
  const search = (root, at, feature, keyed = true) => {
    const stack = [[root, at, 0, keyed]];
    while (stack.length) {
      const [value, where, depth, checkKeys] = stack.pop();
      if (depth > MAX_DEPTH || !value || typeof value !== 'object') continue;
      if (Array.isArray(value)) {
        value.forEach((x, i) => stack.push([x, `${where}[${i}]`, depth + 1, true]));
        continue;
      }
      for (const [k, x] of Object.entries(value)) {
        const path = where ? `${where}.${k}` : k;
        if (checkKeys && isLink(k, x)) found.push({ path, feature });
        stack.push([x, path, depth + 1, true]);
      }
    }
  };
  (Array.isArray(doc.features) ? doc.features : []).forEach((f, i) => {
    const at = `features[${i}]`;
    if (!f || typeof f !== 'object' || f.type !== 'import') return search(f, at, i);
    for (const [k, x] of Object.entries(f)) if (!IMPORT_REFS.has(k)) search(x, `${at}.${k}`, i);
  });
  for (const [k, x] of Object.entries(doc)) {
    if (k === 'features') continue;
    if (isLink(k, x)) found.push({ path: k, feature: undefined });
    search(x, k, undefined, !BODY_MAPS.has(k));
  }
  return found;
}

// What Review draft can convert: the sketches whose links are all of the design's links, by
// feature id and name, and how many links are anywhere else (only SolidCraft can remove those).
export function linkedSketches(source) {
  const doc = typeof source === 'string' ? JSON.parse(source) : source;
  const sketches = new Map();
  let other = 0;
  for (const { feature } of findLinks(doc)) {
    const f = feature === undefined ? undefined : doc.features[feature];
    if (f && f.type === 'sketch' && Number.isSafeInteger(f.id)) {
      if (!sketches.has(f.id)) sketches.set(f.id, { id: f.id, name: typeof f.name === 'string' ? f.name : '' });
    } else other++;
  }
  return { sketches: [...sketches.values()], other };
}
