import { releaseByHash, releases, type Release } from './releases.ts';

// Section labels and keys are the same in every release (releases.ts).
const details = releases[0].details;
/** The newest complete release; a Git revision may still use an older one (isFullRelease). */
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
export function isDetail(name:string):name is keyof typeof details {
  return Object.hasOwn(details,name);
}

// Only these public PT1.5 sections share this reference frame. Never infer
// additional sections from arbitrary paths, forks or private import names.
export const sections=[
  {key:'frame',label:'Frame',color:0xabc5e3},
  {key:'mounts-and-guides',label:'Mounts and guides',color:0xffae56},
  {key:'landing-gear',label:'Landing gear',color:0x61d4a4},
  {key:'propulsion',label:details.propulsion.label,color:0xe8a072},
  {key:'power',label:details.power.label,color:0x75b66c},
  {key:'avionics',label:details.avionics.label,color:0x8cd6d7},
  {key:'sensors',label:details.sensors.label,color:0xd4a3ef},
  {key:'harness',label:details.harness.label,color:0xf0d154},
  {key:'fasteners',label:details.fasteners.label,color:0x97a3b5},
  {key:'longshot',label:details.longshot.label,color:0xe78b95},
] as const;
export type Section=typeof sections[number]['key'];
export type ReadSection=(name:Section,sha:string)=>Promise<string>;
export function isSection(name:string):name is Section {
  return sections.some(s=>s.key===name);
}
export type AssemblyContext={sha:string; read:ReadSection; name:Section};
export type AssemblyViewSource={sha:string; read:ReadSection; names:Section[]};

// Keep this release independent of QuickMesh: updating a display cache must
// never opt a new source revision into an older editable document.
const originalSources = [
  {name:'frame',src:'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c'},
  {name:'mounts-and-guides',src:'0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3'},
];
const airframeSources = (r: Release) =>
  (['frame', 'mounts-and-guides', 'landing-gear'] as const).map(name => ({ name, src: r.airframe[name].src }));
const fullSources = (r: Release) =>
  [...airframeSources(r), ...Object.entries(r.details).map(([name, { src }]) => ({ name, src }))];
async function hash(buffer:ArrayBuffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
}
// This SolidCraft cache is for this exact pair, not every revision with the
// same STEP blobs. Never pass user input, a draft hash or a PR URL to the editor.
const airframeHash='d31dddf584d27dd0b6f6d61eb92e98020679c3ff75799929f921598c69392f67';
// The cached document for exactly these Git sources: the 83-body pair, a release's three-section
// airframe or a complete release (releases.ts). '' for anything else, which opens section by section.
export async function airframeCache(items:{key:string;text:string}[]){
  if(!globalThis.crypto?.subtle)return '';
  const choices: [{name:string;src:string}[], string][] = [[originalSources, airframeHash]];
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
