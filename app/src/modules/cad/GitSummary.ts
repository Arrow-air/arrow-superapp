// Engineering change summary for one SolidCraft JSON design: what a reviewer should look at.
// Reads the JSON only. It never evaluates geometry, so it says so wherever it is shown.
// Plain erasable TypeScript; node --test loads it directly (imports name their .ts file).
import { placementChanges, type PlacementChanges } from './LinkedParts.ts';

export interface ParamChange { name: string; before: string | null; after: string | null }
export interface FeatureRef { id: string; name: string; type: string }
export interface FeatureEdit extends FeatureRef { fields: string[]; renamed?: string }
export interface Summary {
  kind: 'new' | 'modified' | 'unchanged';
  params: ParamChange[];
  added: FeatureRef[]; removed: FeatureRef[]; modified: FeatureEdit[];
  reordered: boolean;
  meta: { label: string; before: string; after: string }[];
  counts: { params: [number, number]; features: [number, number]; bytes: [number, number] };
  // Sections with components only: placed bodies changed and unchanged, shared parts, independents.
  placements?: PlacementChanges;
}

type Doc = { format: string; name?: unknown; units?: unknown; params: any[]; features: any[]; [key: string]: unknown };
function parse(text: string): Doc {
  const d = JSON.parse(text);
  if (typeof d?.format !== 'string' || !Array.isArray(d.params) || !Array.isArray(d.features))
    throw Error('Expected SolidCraft JSON.');
  return d;
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
const str = (v: unknown) => v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
function ref(f: any, i: number): FeatureRef {
  return { id: String(f?.id ?? '#' + (i + 1)), name: str(f?.name) || 'Unnamed', type: str(f?.type) || 'feature' };
}

export function summarize(before: string | null, after: string): Summary {
  const b = before === null ? null : parse(before), a = parse(after);
  const params = (d: Doc | null) => new Map((d?.params ?? []).map((p: any) => [str(p?.name), str(p?.expr ?? p?.expression)]));
  const left = params(b), right = params(a);
  const paramChanges: ParamChange[] = [];
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const x = left.has(name) ? left.get(name)! : null, y = right.has(name) ? right.get(name)! : null;
    if (x !== y) paramChanges.push({ name, before: x, after: y });
  }
  const features = (d: Doc | null) => new Map((d?.features ?? []).map((f: any, i: number) => [ref(f, i).id, { f, i }]));
  const old = features(b), next = features(a);
  const added: FeatureRef[] = [], removed: FeatureRef[] = [], modified: FeatureEdit[] = [];
  for (const [id, { f, i }] of next) {
    const prior = old.get(id);
    if (!prior) { added.push(ref(f, i)); continue; }
    if (same(prior.f, f)) continue;
    const keys = new Set([...Object.keys(prior.f ?? {}), ...Object.keys(f ?? {})]);
    const fields = [...keys].filter(k => k !== 'id' && !same(prior.f?.[k], f?.[k]));
    const edit: FeatureEdit = { ...ref(f, i), fields };
    if (str(prior.f?.name) !== str(f?.name)) edit.renamed = str(prior.f?.name);
    modified.push(edit);
  }
  for (const [id, { f, i }] of old) if (!next.has(id)) removed.push(ref(f, i));
  const order = (m: Map<string, unknown>, other: Map<string, unknown>) => [...m.keys()].filter(k => other.has(k));
  const reordered = !same(order(old, next), order(next, old));
  const meta: Summary['meta'] = [];
  if (b) for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (key === 'params' || key === 'features' || same(b[key], a[key])) continue;
    const text = (v: unknown) => { const s = str(v); return s.length > 80 ? s.slice(0, 77) + '…' : s || '—'; };
    meta.push({ label: key, before: text(b[key]), after: text(a[key]) });
  }
  const kind = !b ? 'new' : before === after ? 'unchanged' : 'modified';
  const placements = kind === 'modified' ? placementChanges(before, after) : undefined;
  // New parts, placements, moves, independent placements, unlocked groups and joints change these
  // three; their own lines say what happened.
  const layout = placements && layoutLines(placements) ? ['assembly', 'components', 'occurrences'] : [];
  return { kind, params: paramChanges, added, removed, modified, reordered, meta: meta.filter(m => !layout.includes(m.label)),
    counts: { params: [b?.params.length ?? 0, a.params.length], features: [b?.features.length ?? 0, a.features.length],
      bytes: [before === null ? 0 : bytes(before), bytes(after)] },
    placements };
}

const layoutLines = (p: PlacementChanges) =>
  p.independent.length + p.parts.length + p.moved.length + p.placed.length + p.unlocked.length + p.joints.length;

// 'ST-MOUNT-004 BatGuide_v4_B'
export const partLabel = (p: { part: string; title: string }) => [p.part, p.title].filter(Boolean).join(' ');

// '5 changed · 1 added · 14 unchanged'
export const placementCounts = (p: PlacementChanges) =>
  p.changed + ' changed · ' + (p.added ? p.added + ' added · ' : '') + p.unchanged + ' unchanged';

const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);
const round = (v: number, places: number) => {
  const r = Math.round(v * 10 ** places) / 10 ** places;
  return Object.is(r, -0) ? 0 : r;
};
// '5 mm (+5, 0, 0) · turned 90°': along the placement's parent axes.
export function moveText(m: PlacementChanges['moved'][number]) {
  const out = [];
  if (round(m.distance, 3)) out.push(round(m.distance, 3) + ' mm (' +
    m.translation.map(v => (round(v, 3) > 0 ? '+' : '') + round(v, 3)).join(', ') + ')');
  if (round(m.rotation, 2)) out.push('turned ' + round(m.rotation, 2) + '°');
  return out.join(' · ') || 'moved less than 0.001 mm';
}
export const partText = (d: PlacementChanges['parts'][number]) => plural(d.bodies, 'body', 'bodies') + ' · ' +
  (d.placements === 1 ? 'placed once' : 'placed ' + d.placements + ' times');

export function headline(s: Summary) {
  if (s.kind === 'new') return 'New design · ' + s.counts.features[1] + ' features · ' + s.counts.params[1] + ' parameters';
  if (s.kind === 'unchanged') return 'No changes';
  const p = s.placements;
  const parts = [
    p?.parts.length && plural(p.parts.length, 'new part', 'new parts'),
    p?.moved.length && p.moved.length + ' moved',
    p?.placed.length && plural(p.placed.length, 'new placement', 'new placements'),
    s.params.length && s.params.length + (s.params.length === 1 ? ' parameter' : ' parameters'),
    s.added.length && s.added.length + ' added', s.removed.length && s.removed.length + ' removed',
    s.modified.length && s.modified.length + ' modified', s.reordered && 'timeline reordered',
    s.meta.length && s.meta.length + (s.meta.length === 1 ? ' setting' : ' settings'),
  ].filter(Boolean);
  return parts.join(' · ') || 'Formatting only';
}

const cell = (s: string | null) => s === null ? '—' : '`' + s.replace(/`/g, 'ʼ').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').slice(0, 120) + '`';
const plain = (s: string) => s.replace(/[|`*_<>[\]\\]/g, ' ').replace(/[\r\n]+/g, ' ').slice(0, 120);

// GitHub Markdown for the PR description. Values are code spans; names are escaped.
export function markdown(s: Summary, at: { path: string; base: string }) {
  const lines = ['### Engineering change summary', '',
    '`' + at.path + '` · ' + (s.kind === 'new' ? 'new design' : 'modified') + ' · base `' + at.base.slice(0, 12) + '`', '',
    '**' + headline(s) + '**'];
  const p = s.placements;
  const list = (label: string, items: string[]) => {
    if (!items.length) return;
    lines.push('', label + ':');
    for (const item of items.slice(0, 25)) lines.push('- ' + item);
    if (items.length > 25) lines.push('- …and ' + (items.length - 25) + ' more');
  };
  if (p) {
    lines.push('', '**Placements:** ' + placementCounts(p) + ' (' + p.total + ' placed bodies)');
    for (const d of p.shared) lines.push('', 'This edit changes all ' + d.placements + ' placements of ' + cell(partLabel(d)) + '.');
    for (const d of p.independent) lines.push('', 'Made independent: ' + cell(partLabel(d)) + ' at ' + cell(d.instance) +
      ' now has its own definition. The other placements keep the shared one.');
    list('New parts', p.parts.map(d => cell(partLabel(d) || d.name) + ' · ' + partText(d)));
    list('Moved', p.moved.map(m => cell(partLabel(m)) + (m.instance ? ' at ' + cell(m.instance) : '') + ' · ' + moveText(m)));
    list('Added placements', p.placed.map(d => cell(partLabel(d)) + ' at ' + cell(d.instance) + ' · now in ' + d.placements + ' places'));
    list('Unlocked (Unlock Contents: these parts are no longer held together)', p.unlocked.map(g => cell(g.name)));
    list('New joints', p.joints.map(j => cell(j.name) + ' (' + plain(j.kind) + ')'));
  }
  if (s.params.length) {
    lines.push('', '| Parameter | Before | After |', '| --- | --- | --- |');
    for (const p of s.params.slice(0, 40)) lines.push('| ' + plain(p.name) + ' | ' + cell(p.before) + ' | ' + cell(p.after) + ' |');
    if (s.params.length > 40) lines.push('', '…and ' + (s.params.length - 40) + ' more parameters.');
  }
  const feature = (f: FeatureRef) => plain(f.name) + ' (' + plain(f.type) + ', id ' + plain(f.id) + ')';
  if (s.kind !== 'new') {
    list('Added features', s.added.map(feature));
    list('Removed features', s.removed.map(feature));
    list('Modified features', s.modified.map(f => feature(f) + (f.renamed !== undefined ? ', renamed from ' + plain(f.renamed) : '') +
      (f.fields.length ? ': ' + f.fields.slice(0, 8).map(plain).join(', ') : '')));
    if (s.reordered) lines.push('', 'The feature timeline order changed.');
    list('Document settings', s.meta.map(m => plain(m.label) + ': ' + cell(m.before) + ' → ' + cell(m.after)));
  }
  lines.push('', '<sub>Generated by Arrow Shared CAD from the JSON. It does not check geometry: compare the models before approving.</sub>');
  return lines.join('\n');
}
