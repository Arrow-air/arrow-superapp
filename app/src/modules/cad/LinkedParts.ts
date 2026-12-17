// Linked parts in a SolidCraft section: a definition (a component that owns bodies) placed in
// more than one place, so one edit changes every placement. Reads the section JSON only
// (components, occurrences, body_components and what the features name); never geometry.
// Plain erasable TypeScript, no imports: node --test loads it directly.

type Json = Record<string, any>;

export interface Placement {
  path: number[];   // occurrence ids from the top of the section down
  label: string;    // their names joined by '/', as SolidCraft qualifies a body's name
  instance: string; // the placement's own name, e.g. 'BatGuide_LB_P', or 'n of N'
}
export interface Definition {
  component: number;
  part: string;     // part number, e.g. 'ST-MOUNT-004' ('' when the name has none)
  title: string;    // the rest of the name, e.g. 'BatGuide_v4_B'
  bodies: string[]; // the bodies it owns, by name
  placements: Placement[];
}
export interface Section {
  definitions: Map<number, Definition>;
  owner: Map<string, number>; // body name → the component that owns it
  components: Set<number>;
}

const MAX_PLACEMENTS = 4096;
const int = (v: unknown): v is number => Number.isSafeInteger(v);

export function partNumber(name: string) {
  return /^([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d{3})(?![0-9])/.exec(name)?.[1] ?? '';
}
// 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N] (2)' → 'BatGuide_v4_B'
function title(name: string, part: string) {
  const rest = name.slice(part.length).replace(/^[-_ ]+/, '').replace(/ \(\d+\)$/, '').replace(/ \[[^\]]*\]$/, '');
  return rest || name;
}
// 'ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]:1' → 'BatGuide_LB_P'
function instanceName(name: string) {
  return /\[([^\]]+)\](?::\d+)?$/.exec(name)?.[1] ?? '';
}

function parse(source: string | Json): Json | undefined {
  try {
    const doc = typeof source === 'string' ? JSON.parse(source) : source;
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.occurrences) || !Array.isArray(doc.features) ||
        !doc.body_components || typeof doc.body_components !== 'object') return;
    return doc;
  } catch { return; }
}

// Which component owns each body: the imported ones by body_components, then the timeline:
// a copy's new bodies belong to the copy's component until a body transfer moves them.
function owners(doc: Json) {
  const owner = new Map<string, number>();
  for (const [name, component] of Object.entries(doc.body_components)) if (int(component)) owner.set(name, component);
  for (const f of doc.features) {
    if (!f || typeof f !== 'object' || f.type === 'import' || f.suppressed === true) continue;
    for (const name of Array.isArray(f.body_names) ? f.body_names : [])
      if (typeof name === 'string' && !owner.has(name)) owner.set(name, int(f.component) ? f.component : 0);
    if (f.type === 'body_transfer' && int(f.from) && int(f.to))
      for (const name of Array.isArray(f.bodies) ? f.bodies : [])
        if (owner.get(name) === f.from) owner.set(name, f.to);
  }
  return owner;
}

export function readSection(source: string | Json): Section | undefined {
  const doc = parse(source);
  if (!doc) return;
  const occurrences = new Map<number, Json>(), placedBy = new Map<number, Json[]>();
  for (const o of doc.occurrences) {
    if (!o || !int(o.id) || !int(o.component) || !int(o.parent) || typeof o.name !== 'string' || occurrences.has(o.id)) return;
    occurrences.set(o.id, o);
    placedBy.set(o.component, [...(placedBy.get(o.component) ?? []), o]);
  }
  // Every path from the top of the section to a component. 0 is the design itself.
  const memo = new Map<number, number[][]>();
  let count = 0;
  const paths = (component: number, depth = 0): number[][] => {
    if (component === 0) return [[]];
    if (depth > 64) throw Error('Too deep');
    let out = memo.get(component);
    if (!out) {
      out = [];
      for (const o of placedBy.get(component) ?? [])
        for (const p of paths(o.parent, depth + 1)) {
          if (++count > MAX_PLACEMENTS) throw Error('Too many placements');
          out.push([...p, o.id]);
        }
      memo.set(component, out);
    }
    return out;
  };
  const owner = owners(doc), byComponent = new Map<number, string[]>();
  for (const [name, component] of owner) byComponent.set(component, [...(byComponent.get(component) ?? []), name]);
  const definitions = new Map<number, Definition>();
  try {
    for (const [component, bodies] of byComponent) {
      // The shortest name is the main body ('X', not 'X (2)').
      const main = [...bodies].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];
      const part = partNumber(main);
      const placements = paths(component).map((path, i, all) => {
        const names = path.map(id => occurrences.get(id)!.name);
        return { path, label: names.join('/'),
          instance: instanceName(names.at(-1) ?? '') || (all.length > 1 ? (i + 1) + ' of ' + all.length : '') };
      });
      definitions.set(component, { component, part, title: title(main, part), bodies, placements });
    }
  } catch { return; }
  const components = new Set<number>((Array.isArray(doc.components) ? doc.components : []).map((c: Json) => c?.id).filter(int));
  return { definitions, owner, components };
}

export const isLinked = (d?: Definition) => !!d && d.placements.length > 1;

// The definition and placement behind a body name as SolidCraft shows it: 'Body' for one
// placement, 'Body (top:1/…/that:1)' for every other. `shown` is every body name in view;
// it says which placement has the plain name. Unknown or ambiguous names give undefined.
export function locate(section: Section, name: string, shown: Iterable<string>) {
  const names = new Set(shown);
  for (const d of section.definitions.values()) for (const body of d.bodies) {
    if (name === body) {
      const plain = d.placements.filter(p => !names.has(body + ' (' + p.label + ')'));
      if (plain.length === 1) return { definition: d, placement: plain[0], body };
    } else if (name.startsWith(body + ' (') && name.endsWith(')')) {
      const label = name.slice(body.length + 2, -1);
      const placement = d.placements.find(p => p.label === label);
      if (placement) return { definition: d, placement, body };
    }
  }
}
// Every shown body of every placement of a definition, to highlight them together.
export function namesOf(section: Section, definition: Definition, shown: Iterable<string>) {
  const names = [...shown];
  return names.filter(n => locate(section, n, names)?.definition === definition);
}

export interface PlacementChanges {
  // Placed bodies in the draft: changed (an edit or a move), added (a new part or placement), unchanged.
  total: number; changed: number; added: number; unchanged: number;
  // Linked definitions this draft changes: every one of their placements changes with them.
  shared: { component: number; part: string; title: string; placements: number }[];
  // Placements that became their own definition (Make this one independent).
  independent: { component: number; part: string; title: string; instance: string }[];
  // New parts: components the draft adds, the bodies they own and their placements.
  parts: { component: number; name: string; part: string; title: string; bodies: number; placements: number }[];
  // Placements that moved: how far, along their parent's axes (mm), and how far they turned (degrees).
  moved: { occurrence: number; part: string; title: string; instance: string;
    translation: [number, number, number]; distance: number; rotation: number }[];
  // Another placement of a part that was already there (a 7th battery guide).
  placed: { occurrence: number; component: number; part: string; title: string; instance: string; placements: number }[];
  // Rigid groups unlocked to move their parts (Unlock Contents), and new joints.
  unlocked: { id: number; name: string }[];
  joints: { id: number; name: string; kind: string }[];
}

type Matrix = number[][];
const IDENTITY: Matrix = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const matrix = (t: unknown): t is Matrix => Array.isArray(t) && t.length === 4 &&
  t.every(c => Array.isArray(c) && c.length === 4 && c.every(v => typeof v === 'number' && Number.isFinite(v)));
// A placement's move from one transform (4 columns, translation last) to another.
function movement(from: Matrix, to: Matrix) {
  const translation = [0, 1, 2].map(i => to[3][i] - from[3][i]) as [number, number, number];
  // The turn R1·R0ᵀ: its trace is the sum of the products of the two rotations' entries.
  let trace = 0;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) trace += to[c][r] * from[c][r];
  const rotation = Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180 / Math.PI;
  return { translation, distance: Math.hypot(...translation), rotation };
}
const byId = (list: unknown) => new Map<number, Json>((Array.isArray(list) ? list : [])
  .filter((x: Json) => x && typeof x === 'object' && int(x.id)).map((x: Json) => [x.id, x]));
const groups = (doc: Json, key: 'rigid_groups' | 'joints') => byId(doc.assembly?.[key]);

// What a draft changes, counted in placed bodies (Mounts and guides has 20). Changed means a
// feature added, edited or removed in the draft acts on that definition, a placement on its path
// moved, or the placement became independent; added means a new part or placement holds it. From
// the JSON only: whether the geometry really moved is for the 3D comparison. Lenient: a draft the
// checker refuses (scripts/cad/placements.mjs) still gets a summary.
export function placementChanges(before: string | null, after: string): PlacementChanges | undefined {
  if (before === null) return;
  const a = parse(before), b = parse(after);
  const A = a && readSection(a), B = b && readSection(b);
  if (!A || !B || !B.definitions.size) return;
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const old = new Map<unknown, Json>(a!.features.map((f: Json) => [f?.id, f]));
  const next = new Map<unknown, Json>(b!.features.map((f: Json) => [f?.id, f]));
  const edits = [...b!.features.filter((f: Json) => !old.has(f?.id) || !same(old.get(f?.id), f)),
    ...a!.features.filter((f: Json) => !next.has(f?.id))];
  const oa = byId(a!.occurrences), ob = byId(b!.occurrences);
  // A new definition that a body transfer filled from an existing one, one of whose placements is
  // gone: an independent placement.
  const gone = new Set([...oa.values()].filter(o => !ob.has(o.id)).map(o => o.component));
  const independent = new Set<number>();
  for (const f of edits)
    if (f?.type === 'body_transfer' && !A.components.has(f.to) && A.definitions.has(f.from) && B.definitions.has(f.to) &&
        gone.has(f.from))
      independent.add(f.to);
  // A part this draft adds (not an independent copy of one that was there).
  const isNew = (c: number) => !A.components.has(c) && !independent.has(c);
  const touched = new Map<number, Set<string> | 'all'>();
  const mark = (component: number, body?: string) => {
    const now = touched.get(component);
    if (now === 'all') return;
    if (!body) return void touched.set(component, 'all');
    touched.set(component, new Set([...(now ?? []), body]));
  };
  const known = (name: string) => B.owner.has(name) || A.owner.has(name);
  // 'Body (top:1/…)' names the body 'Body' at one placement; the edit acts on the definition.
  const base = (name: string) => {
    if (known(name)) return name;
    for (let at = name.lastIndexOf(' ('); at > 0; at = name.lastIndexOf(' (', at - 1))
      if (name.endsWith(')') && known(name.slice(0, at))) return name.slice(0, at);
    return name;
  };
  for (const f of edits) {
    if (!f || typeof f !== 'object' || f.type === 'import') continue;
    if (f.copy === true) continue; // a copy leaves what it copies as it was
    if (f.type === 'body_transfer') { if (int(f.to) && !independent.has(f.to)) mark(f.to); continue; }
    const bodies = (Array.isArray(f.bodies) ? f.bodies : []).filter((n: unknown) => typeof n === 'string').map(base);
    const owned = bodies.filter((n: string) => B.owner.has(n));
    if (owned.length) for (const n of owned) mark(B.owner.get(n)!, n);
    else {
      const component = int(f.component) ? f.component : 0;
      if (B.definitions.has(component)) mark(component);
    }
  }
  // What the placements did: new ones (other than an independent one's), and moves.
  const names = new Map<number, string>((Array.isArray(b!.components) ? b!.components : [])
    .filter((c: Json) => int(c?.id) && typeof c.name === 'string').map((c: Json) => [c.id, c.name]));
  // Imported bodies carry the part number; a new part's bodies are SolidCraft's 'Body1', so its
  // component name says what it is.
  const label = (component: number) => {
    const d = !isNew(component) && B.definitions.get(component);
    if (d) return { part: d.part, title: d.title };
    const name = names.get(component) ?? '';
    const part = partNumber(name);
    return { part, title: title(name, part) };
  };
  const where = (o: Json) => instanceName(o.name) || String(o.name ?? '');
  const added = new Set<number>(), moved: PlacementChanges['moved'] = [];
  for (const [id, o] of ob) {
    const prior = oa.get(id);
    if (!prior) {
      if (independent.has(o.component)) {
        if (matrix(o.transform) && !same(o.transform, IDENTITY))
          moved.push({ occurrence: id, ...label(o.component), instance: where(o), ...movement(IDENTITY, o.transform) });
      } else added.add(id);
    } else if (!same(prior.transform, o.transform) && matrix(prior.transform) && matrix(o.transform)) {
      moved.push({ occurrence: id, ...label(o.component), instance: where(o), ...movement(prior.transform, o.transform) });
    }
  }
  const movedIds = new Set(moved.map(m => m.occurrence));
  let total = 0, changed = 0, fresh = 0;
  for (const d of B.definitions.values()) {
    const t = independent.has(d.component) ? 'all' : touched.get(d.component);
    for (const p of d.placements) {
      total += d.bodies.length;
      if (p.path.some(id => added.has(id))) fresh += d.bodies.length;
      else if (t === 'all' || p.path.some(id => movedIds.has(id))) changed += d.bodies.length;
      else if (t) changed += [...t].filter(n => d.bodies.includes(n)).length;
    }
  }
  const shared = [...touched.keys()].map(c => B.definitions.get(c)!)
    .filter(d => d && isLinked(d) && !independent.has(d.component) && !isNew(d.component))
    .map(d => ({ component: d.component, part: d.part, title: d.title, placements: d.placements.length }));
  const made = [...independent].map(c => {
    const d = B.definitions.get(c)!;
    const name = names.get(c);
    return { component: c, part: d.part, title: d.title,
      instance: (typeof name === 'string' && instanceName(name)) || d.placements[0]?.instance || '' };
  });
  const parts = [...B.components].filter(isNew).map(c => {
    const name = names.get(c) ?? '';
    return { component: c, name, ...label(c), bodies: [...B.owner.values()].filter(x => x === c).length,
      placements: B.definitions.get(c)?.placements.length ?? [...ob.values()].filter(o => o.component === c).length };
  });
  const placed = [...added].map(id => ob.get(id)!).filter(o => A.components.has(o.component))
    .map(o => ({ occurrence: o.id as number, component: o.component as number, ...label(o.component), instance: where(o),
      placements: B.definitions.get(o.component)?.placements.length ?? 0 }));
  const groupsA = groups(a!, 'rigid_groups'), groupsB = groups(b!, 'rigid_groups');
  const unlocked = [...groupsA.values()].filter(g => !groupsB.has(g.id)).map(g => ({ id: g.id as number, name: String(g.name ?? '') }));
  const jointsA = groups(a!, 'joints');
  const joints = [...groups(b!, 'joints').values()].filter(j => !jointsA.has(j.id))
    .map(j => ({ id: j.id as number, name: String(j.name ?? ''), kind: String(j.kind ?? '') }));
  return { total, changed, added: fresh, unchanged: total - changed - fresh, shared, independent: made, parts,
    moved: moved.sort((x, y) => x.occurrence - y.occurrence), placed, unlocked, joints };
}
