// Only the reviewed Caribou imports. A file never chooses a URL, repository or write path.
// ZIP and STEP bytes are processed in a disposable worker, not in Vue, Git or IndexedDB.
import { unzipSync, zipSync } from 'fflate';
import solidcraft from '../../../scripts/cad/solidcraft.json' with { type: 'json' };

export const parts = {
  frame: { hash:'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286', bytes:8373427 },
  'mounts-and-guides': { hash:'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106', bytes:2883878 },
  'landing-gear': { hash:'83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f', bytes:2796169 },
} as const;
type Part = keyof typeof parts;
const store = 'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/';
const MAX = 8 * 1024 * 1024;
const enc = new TextEncoder();
const decode = (v:Uint8Array) => new TextDecoder('utf-8',{fatal:true}).decode(v);
const invalid = 'Choose the .sc design saved by SolidCraft, not a ZIP folder, STEP or JSON file.';
const different = 'This isn’t a supported Caribou section. Download Frame or Mounts and guides here and edit that copy.';
const stale = 'This copy doesn’t match the current parts or placements. Keep your file, download a fresh copy and reapply the edit.';
const damaged = 'The file is incomplete or damaged. Save a new .sc copy in SolidCraft and try again.';
const unsupported = 'Keep the original assembly and add features to it. External files and replacement imports aren’t supported.';
const ref = (key:Part) => 'blobs/'+parts[key].hash+'.step';
const keys = Object.keys(parts) as Part[];
const stable = (value:unknown) => JSON.stringify(value,(_k,v)=> v && typeof v==='object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
function requireFile(ok:unknown, message:string):asserts ok { if(!ok)throw Error(message); }

// Arrow runs one SolidCraft release (scripts/cad/solidcraft.json). Designs saved by it or an
// older release open here; a newer format waits for Arrow's daily upgrade.
const notSolidcraft = `This file needs a design saved by SolidCraft ${solidcraft.version} or older. Try the browser editor instead.`;
function checkFormat(format:unknown) {
  const number = typeof format === 'string' ? /^solidcraft\/([1-9][0-9]{0,8})$/.exec(format)?.[1] : undefined;
  requireFile(number, notSolidcraft);
  requireFile(Number(number) <= solidcraft.format,
    `This file was saved by a newer SolidCraft (format ${number}). Arrow runs SolidCraft ${solidcraft.version} ` +
    `(format ${solidcraft.format}) and updates daily. Try again after the next update, or make the change in the browser editor.`);
}

function design(text:string, key:Part) {
  requireFile(enc.encode(text).length<=MAX, 'This design exceeds 8 MiB of editing data. Try a smaller edit.');
  const doc = JSON.parse(text, (k,v)=>{
    if(['__proto__','prototype','constructor','links','linked','link','records_blob','link_faces'].includes(k)
      && !(k==='links' && v && Object.keys(v).length===0)) throw Error(unsupported);
    if(typeof v==='number' && !Number.isFinite(v))throw Error(damaged);
    if(typeof v==='string' && (v.includes('\0') || (v.startsWith('blobs/') && k!=='step_blob')))throw Error(unsupported);
    return v;
  });
  checkFormat(doc?.format);
  requireFile(Array.isArray(doc.features) && Array.isArray(doc.params), notSolidcraft);
  const ids = new Set<number>();
  for(const f of doc.features) {
    requireFile(f && typeof f.type==='string' && Number.isSafeInteger(f.id) && !ids.has(f.id), damaged);
    ids.add(f.id);
  }
  const [first] = doc.features;
  requireFile(first?.type==='import' && first.step==='' && first.step_blob===ref(key) &&
    first.records==null && !doc.features.slice(1).some((f:any)=>f.type==='import'),unsupported);
  // Do not accept paths, linked documents or embedded payloads hidden in later features.
  function check(o:unknown,depth:number) {
    requireFile(depth<100, damaged);
    if(!o || typeof o!=='object')return;
    for(const [k,v] of Object.entries(o)) {
      if(o!==first && (k==='file'||k==='step'||k==='records'||k.endsWith('_blob')))throw Error(unsupported);
      check(v,depth+1);
    }
  }
  check(doc,0);
  delete doc.links;
  return doc;
}

async function verify(key:Part, data:Uint8Array<ArrayBuffer>) {
  const expected = parts[key];
  requireFile(data.length===expected.bytes, damaged);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  requireFile(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')===expected.hash,
    'The original geometry changed. Download a fresh copy and add your edits without replacing the import.');
}

export async function desktopPackage(name:string, text:string, request:typeof fetch=fetch) {
  const key = keys.find(k=>k===name);
  requireFile(key, different);
  design(text,key);
  const item = parts[key];
  const res = await request(store+item.hash,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  requireFile(res.ok && !!res.body,'The model is unavailable. Please try the download again.');
  const reader = res.body.getReader();
  const geometry = new Uint8Array(item.bytes);
  let offset = 0;
  for(;;){
    const {done,value} = await reader.read();
    if(done)break;
    if(offset+value.byteLength>geometry.length){await reader.cancel();throw Error(damaged);}
    geometry.set(value,offset);
    offset+=value.byteLength;
  }
  requireFile(offset===item.bytes,damaged);
  await verify(key,geometry);
  return zipSync({
    [ref(key)]:geometry,
    'document.json':enc.encode(text),
    'container.json':enc.encode('{"format":"solidcraft-container/1"}'),
  },{level:3});
}

export async function openDesktop(file:File) {
  requireFile(/\.sc$/i.test(file.name) && file.size>=22,invalid);
  requireFile(file.size<=32*1024*1024,'This file exceeds 32 MiB. Save just one Caribou section.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  requireFile(bytes[0]===80 && bytes[1]===75 && bytes[2]===3 && bytes[3]===4,invalid);
  const entries = new Map<string,number>();
  let key:Part|undefined;
  const data = unzipSync(bytes,{filter:({name,originalSize,size,compression})=>{
    requireFile(entries.size<64 && !entries.has(name) && size<=file.size,damaged);
    entries.set(name,originalSize);
    // SolidCraft's disposable preview and mesh caches are never inflated.
    if(/^cache\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(name))return false;
    requireFile((compression===0 && size===originalSize) || compression===8,damaged);
    if(name==='document.json')requireFile(originalSize<=MAX,damaged);
    else if(name==='container.json')requireFile(originalSize<=512,damaged);
    else {
      const match = keys.find(k=>ref(k)===name);
      requireFile(match && !key,different);
      requireFile(originalSize===parts[match].bytes,damaged);
      key = match;
    }
    return true;
  }});
  requireFile(key && data['document.json'] && data['container.json'],different);
  for(const [name,v] of Object.entries(data))requireFile(v.byteLength===entries.get(name),damaged);
  requireFile(JSON.parse(decode(data['container.json']))?.format==='solidcraft-container/1',invalid);
  const document = decode(data['document.json']);
  design(document,key);
  await verify(key,new Uint8Array(data[ref(key)]));
  return {name:key, document};
}

// File > Save As renames the document. Compare the actual import and assembly, not that name.
// This beta accepts additive edits, not replacement timelines or an earlier, unlinked assembly.
export function desktopChange(name:string, before:string, incoming:string) {
  const key = keys.find(k=>k===name);
  requireFile(key,different);
  const base=design(before,key), doc=design(incoming,key);
  doc.name=base.name;
  for(const field of ['units','occurrences','components','body_offsets','assembly']) {
    requireFile(stable(base[field])===stable(doc[field]),stale);
  }
  for(const [body,id] of Object.entries(base.body_components??{})){
    requireFile(doc.body_components?.[body]===id,stale);
  }
  requireFile(base.features.every((v:unknown,i:number)=>stable(v)===stable(doc.features[i])),stale);
  requireFile(base.params.every((v:unknown,i:number)=>stable(v)===stable(doc.params[i])),stale);
  requireFile(doc.features.length>base.features.length || doc.params.length>base.params.length,
    'No new features or parameters found. Save your edit in SolidCraft, then choose the edited .sc file.');
  // Keep unchanged top-level fields byte-for-byte, including decimal precision (bridge.html).
  const fields = new Map<string,string>();
  for(const part of before.trim().slice(1,-1).split(/,\n(?=  "[a-z_]+": )/)){
    const m=/^\s*"([a-z_]+)": ([\s\S]+)$/.exec(part);
    if(m)fields.set(m[1],m[2].trim());
  }
  const lines = Object.keys(doc).sort().map(k=>{
    let raw=stable(doc[k]);
    if(fields.has(k) && raw===stable(base[k]))raw=fields.get(k)!;
    else if((k==='features'||k==='params') && doc[k].length)raw='[\n    '+doc[k].map(stable).join(',\n    ')+'\n  ]';
    return '  '+JSON.stringify(k)+': '+raw;
  });
  const result='{\n'+lines.join(',\n')+'\n}\n';
  requireFile(enc.encode(result).length<=MAX && stable(JSON.parse(result))===stable(doc),damaged);
  return result;
}
