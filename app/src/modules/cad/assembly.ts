import { anyDetail, nativeKeys, releaseByHash, releases, releaseSections, type DetailKey, type Release } from './releases.ts';

// A native section's label, from the newest release that has it (releases.ts).
const label = (key: DetailKey) => anyDetail(key)?.label ?? key;
/** The newest complete release; isFullRelease accepts any release listed in releases.ts. */
export const fullHash = releases[releases.length - 1].hash;
export const isFullRelease = (hash: string) => releases.some(r => r.hash === hash);
/** The desktop download of a complete release: the one a revision uses, else the newest. */
export function aircraftDownload(hash: string = fullHash) {
  const r = releaseByHash(hash) ?? releases[releases.length - 1];
  return 'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-assemblies-v1/sha256/' + r.hash +
    '?download=Caribou-PT15-Full.sc';
}
export const aircraftMegabytes = (hash: string = fullHash) =>
  Math.round(((releaseByHash(hash) ?? releases[releases.length - 1]).bytes) / 1e6);
export function isDetail(name:string):name is DetailKey {
  return (nativeKeys as string[]).includes(name);
}
/** The newest release with exactly these sections, edited or not: what the desktop download of a
 * revision with them is. Undefined for any other set (an older revision, a partial snapshot). */
export function releaseOfSections(names: readonly string[]): Release | undefined {
  return releases.slice().reverse().find(r => {
    const keys = releaseSections(r);
    return keys.length === names.length && keys.every(k => names.includes(k));
  });
}

// Only these public PT1.5 sections share this reference frame. Never infer
// additional sections from arbitrary paths, forks or private import names.
export const sections=[
  {key:'frame',label:'Frame',color:0xabc5e3},
  {key:'mounts-and-guides',label:'Mounts and guides',color:0xffae56},
  {key:'landing-gear',label:'Landing gear',color:0x61d4a4},
  {key:'propulsion',label:label('propulsion'),color:0xe8a072},
  {key:'power',label:label('power'),color:0x75b66c},
  {key:'avionics',label:label('avionics'),color:0x8cd6d7},
  {key:'sensors',label:label('sensors'),color:0xd4a3ef},
  {key:'harness',label:label('harness'),color:0xf0d154},
  {key:'fasteners',label:label('fasteners'),color:0x97a3b5},
  // Section 10, the Longshot test pack: only in revisions on the 17 Dec release. Taken out on 18 Dec
  // (decision d-2f6ca); drop this line with that release (releases.ts).
  {key:'longshot',label:label('longshot'),color:0xe78b95},
] as const;
export type Section=typeof sections[number]['key'];
export type ReadSection=(name:Section,sha:string)=>Promise<string>;
export function isSection(name:string):name is Section {
  return sections.some(s=>s.key===name);
}
export type AssemblyContext={sha:string; read:ReadSection; name:Section};
export type AssemblyViewSource={sha:string; read:ReadSection; names:Section[]};

// Keep these releases independent of QuickMesh: updating a display cache must
// never opt a new source revision into an older editable document.
const airframeSources = (r: Release) =>
  (['frame', 'mounts-and-guides', 'landing-gear'] as const).map(name => ({ name, src: r.airframe[name].src }));
const fullSources = (r: Release) =>
  [...airframeSources(r), ...Object.entries(r.details).map(([name, detail]) => ({ name, src: detail!.src }))];
async function hash(buffer:ArrayBuffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
}
// The cached document for exactly these Git sources: a release's three-section airframe or a
// complete release (releases.ts). '' for anything else, which opens section by section. Each cache
// is for its exact sources, not every revision with the same STEP blobs. Never pass user input, a
// draft hash or a PR URL to the editor.
export async function airframeCache(items:{key:string;text:string}[]){
  if(!globalThis.crypto?.subtle)return '';
  const choices: [{name:string;src:string}[], string][] = [];
  for (const r of releases) choices.push([airframeSources(r), r.airframeCache.hash], [fullSources(r), r.hash]);
  const hashes = new Map<string,string>();
  for (const [sources, cache] of choices) {
    if (items.length !== sources.length) continue;
    let all = true;
    for (const pin of sources) {
      const item = items.find(i => i.key === pin.name);
      if (!item) { all = false; break; }
      if (!hashes.has(item.key)) hashes.set(item.key, await hash(new TextEncoder().encode(item.text).buffer));
      if (hashes.get(item.key) !== pin.src) { all = false; break; }
    }
    if (all) return cache;
  }
  return '';
}
