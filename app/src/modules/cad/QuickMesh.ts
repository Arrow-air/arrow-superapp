// Published *display only* triangles. Match the whole Git document, not just the
// import or filename. A miss must never show an old version in a review.
import details from './details.json' with { type: 'json' };
import type { BodyMesh, ModelMeshes } from './CompareLoader';

export const pins = [
  {
    name:'frame',count:63,bytes:3503373,inflated:6305232,
    src:'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
    digest:'bb0ad1ff14d7224c82e78b814958c760803b553cd7a5045d7293ad1a5eccac65'
  },
  {
    name:'mounts-and-guides',count:20,bytes:723218,inflated:1408240,
    src:'0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
    digest:'37eee7fbf583f37b9f845f590e53d585f725b4cd76cd009149f699aba187821a'
  },
  {
    name:'landing-gear',count:90,bytes:1803186,inflated:2737992,
    src:'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
    digest:'240aa4c692b0a5d4ae1863c80a1cdb0e8726c1535ebf5f897391327373da74b9'
  }
];
async function hash(buffer:ArrayBuffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
}
type Pin = typeof pins[number];
interface Entry { name:string;visible:boolean;tolerance:number;p:number;i:number;width:2|4 }
function decode(pin:Pin,raw:ArrayBuffer):ModelMeshes {
  const length=new DataView(raw).getUint32(0,true);
  if(raw.byteLength!==pin.inflated || length>64000)throw Error('Invalid preview.');
  const info=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,length)));
  if(info.v!==1||info.src!==pin.src||info.items.length!==pin.count)throw Error('Preview mismatch.');
  let offset=4+Math.ceil(length/4)*4;
  const seen=new Set<string>();
  const bodies:BodyMesh[]=info.items.map(({name,visible,tolerance,p,i,width}:Entry)=>{
    if(seen.has(name)||!Number.isSafeInteger(p)||!Number.isSafeInteger(i)||![2,4].includes(width))throw Error('Invalid mesh.');
    seen.add(name);
    const positions=new Float32Array(raw,offset,p);
    offset+=p*4;
    const index=width===2?new Uint16Array(raw,offset,i):new Uint32Array(raw,offset,i);
    offset+=Math.ceil(i*width/4)*4;
    return {name,visible,tolerance,positions,index};
  });
  if(offset!==raw.byteLength)throw Error('Incomplete preview.');
  return {count:bodies.length,bodies};
}

// `sized` hears the download size once the revision matches a published mesh.
export async function quickMesh(
  text:string, signal:AbortSignal, name?:string, sized?:(bytes:number)=>void,
):Promise<ModelMeshes|undefined>{
  if(!text.includes('"step_blob"') || !globalThis.DecompressionStream || !globalThis.crypto?.subtle)return;
  const src=await hash(new TextEncoder().encode(text).buffer);
  const pin=pins.find(x=>src===x.src && (!name||name===x.name));
  if(!pin)return;
  sized?.(pin.bytes);
  // Requests only identify a reviewed, public object. Never send a draft or its hash.
  const url='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/'+pin.digest;
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
  if(!r.ok||Number(r.headers.get('content-length'))!==pin.bytes)return;
  const buf=await r.arrayBuffer();
  if(buf.byteLength!==pin.bytes||await hash(buf)!==pin.digest)return;
  const stream=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return decode(pin,await new Response(stream).arrayBuffer());
}

/** Assembly overview only. A single indexed mesh per section, with an exclusive
 * end-index for each body. Never feed the simplified triangles to a CAD diff. */
export async function detailPreview(name:keyof typeof details, text:string, signal:AbortSignal, sized:(bytes:number)=>void) {
  const pin=details[name];
  if(!globalThis.crypto?.subtle||await hash(new TextEncoder().encode(text).buffer)!==pin.src)return;
  sized(pin.meshBytes);
  const res=await fetch('/cad/pt15/'+pin.preview+'.bin',{
    signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),credentials:'omit',redirect:'error'
  });
  if(!res.ok)return;
  const compressed=await res.arrayBuffer();
  if(compressed.byteLength!==pin.meshBytes || await hash(compressed)!==pin.preview)return;
  const raw=await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if(raw.byteLength!==pin.inflated)return;
  const length=new DataView(raw).getUint32(0,true), offset=4+Math.ceil(length/4)*4;
  const info=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,length)));
  const rows:[string,number,number?][]=info.rows;
  if(info.k!==Number(pin.idx)||info.approx!==pin.markers||rows.length!==pin.count||
     offset+info.v*12+info.i*4!==raw.byteLength||rows.at(-1)?.[1]!==info.i||
     rows.some(([n,end],i)=>!n||end%3||end<=(rows[i-1]?.[1]??0)))return;
  return {name,visible:true,tolerance:0,rows,positions:new Float32Array(raw,offset,info.v*3),
    index:new Uint32Array(raw,offset+info.v*12,info.i)};
}
