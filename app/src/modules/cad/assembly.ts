import details from './details.json' with { type: 'json' };

export const fullHash='d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819';
export const aircraftDownload='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-assemblies-v1/sha256/'+fullHash+'?download=Caribou-PT15-Full.sc';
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
const withGear = [...originalSources,
  {name:'landing-gear',src:'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a'},
];
const fullSources = [...withGear,...Object.entries(details).map(([name,{src}])=>({name,src}))];
async function hash(buffer:ArrayBuffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
}
// This SolidCraft cache is for this exact pair, not every revision with the
// same STEP blobs. Never pass user input, a draft hash or a PR URL to the editor.
const airframeHash='d31dddf584d27dd0b6f6d61eb92e98020679c3ff75799929f921598c69392f67';
export async function airframeCache(items:{key:string;text:string}[]){
  const sources=items.length===originalSources.length ? originalSources :
    items.length===fullSources.length ? fullSources : withGear;
  if(items.length!==sources.length || !globalThis.crypto?.subtle)return '';
  for(const pin of sources){
    const item=items.find(i=>i.key===pin.name);
    if(!item || await hash(new TextEncoder().encode(item.text).buffer)!==pin.src)return '';
  }
  if(sources===fullSources)return fullHash;
  return sources===originalSources ? airframeHash : '81606ebb482f8c429a0f91a6a33cca0429c46189def4071bcdfa0206973bbed8';
}
