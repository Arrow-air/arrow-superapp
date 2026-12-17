// Only the reviewed Caribou imports. A file never chooses a URL, repository or write path.
// ZIP and STEP bytes are processed in a disposable worker, not in Vue, Git or IndexedDB.
import { Zip, ZipDeflate, unzipSync, zipSync } from 'fflate';
import { findLinks, isLink, linkedSketches } from '../../../scripts/cad/design-links.mjs';
import { layoutChanges } from '../../../scripts/cad/placements.mjs';
import solidcraft from '../../../scripts/cad/solidcraft.json' with { type: 'json' };

import details from './details.json' with { type: 'json' };

export const emptyStep='blobs/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.step';
const aircraftStore='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-assemblies-v1/sha256/d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819';
const aircraftSize=98855958;
const aircraftHash='d6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819';
function detailParts() {
  return Object.fromEntries(Object.entries(details).map(([key,item])=>[key,{hash:item.records,bytes:item.bytes}])) as
    Record<keyof typeof details,{hash:string;bytes:number}>;
}
export const parts = {
  ...detailParts(),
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
const different = 'This isn’t a supported Caribou section. Download a section here and edit that copy.';
const stale = 'This copy doesn’t match the current parts or placements. Keep your file, download a fresh copy and reapply the edit.';
const older = 'If this copy is older than the section here, download a fresh copy and reapply the edit.';
const damaged = 'The file is incomplete or damaged. Save a new .sc copy in SolidCraft and try again.';
const unsupported = 'Keep the original assembly and add features to it. External files and replacement imports aren’t supported.';
const records=(key:Part)=>Object.hasOwn(details,key);
const ref = (key:Part) => 'blobs/'+parts[key].hash+(records(key)?'.records':'.step');
export function matchesSection(key:Part, first:any) {
  return first?.type==='import' && first.step==='' && first.records==null && (records(key)
    ? first.step_blob===emptyStep && first.records_blob===ref(key) && Array.isArray(first.link_faces)
    : first.step_blob===ref(key) && first.records_blob===undefined && first.link_faces===undefined);
}
// Desktop SolidCraft projects a face's edges into a sketch made on it, saved as links that Arrow's
// checker refuses (design-links.mjs). Say which sketches and how to fix them.
function linkedSketchesMessage(sketches:{name:string}[]) {
  const names = sketches.slice(0,3).map(s=>'“'+(s.name.trim().slice(0,60) || 'Sketch')+'”').join(', ') +
    (sketches.length>3 ? ' and '+(sketches.length-3)+' more' : '');
  const one = sketches.length===1;
  return (one ? 'Sketch '+names+' is' : 'Sketches '+names+' are')+' linked to edges of the model, and Arrow can’t check '+
    'linked sketches yet. In SolidCraft, edit '+(one ? 'the sketch' : 'each one')+', right-click one of its projected (purple) '+
    'edges and choose Break Link (the shape doesn’t change), then save and import again. Turning off “Project face edges '+
    'into new sketches” in SolidCraft’s preferences avoids this.';
}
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
  let links = 0;
  const doc = JSON.parse(text, (k,v)=>{
    if(['__proto__','prototype','constructor'].includes(k)) throw Error(unsupported);
    if(isLink(k,v)) links++;
    if(typeof v==='number' && !Number.isFinite(v))throw Error(damaged);
    if(typeof v==='string' && (v.includes('\0') || (v.startsWith('blobs/') && k!=='step_blob' && k!=='records_blob')))throw Error(unsupported);
    return v;
  });
  // Any link is refused. When every one is a sketch's, name those sketches and Break Link.
  if(links) {
    const found = findLinks(doc), sketches = linkedSketches(doc).sketches;
    const onlySketches = found.length===links && found.every(l=>l.feature!==undefined && doc.features[l.feature]?.type==='sketch');
    throw Error(onlySketches && sketches.length ? linkedSketchesMessage(sketches) : unsupported);
  }
  checkFormat(doc?.format);
  requireFile(Array.isArray(doc.features) && Array.isArray(doc.params), notSolidcraft);
  const ids = new Set<number>();
  for(const f of doc.features) {
    requireFile(f && typeof f.type==='string' && Number.isSafeInteger(f.id) && !ids.has(f.id), damaged);
    ids.add(f.id);
  }
  const [first] = doc.features;
  requireFile(matchesSection(key,first) && !doc.features.slice(1).some((f:any)=>f.type==='import'),unsupported);
  // Do not accept paths, linked documents or embedded payloads hidden in later features.
  function check(o:unknown,depth:number) {
    requireFile(depth<100, damaged);
    if(!o || typeof o!=='object')return;
    for(const [k,v] of Object.entries(o)) {
      if(o!==first && (k==='file'||k==='step'||k==='records'||k==='link_faces'||k.endsWith('_blob')))throw Error(unsupported);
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

async function fetchBytes(request:typeof fetch,url:string,bytes:number,range?:string) {
  const res = await request(url,{headers:range?{Range:range}:undefined,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  requireFile(res.ok && !!res.body,'The model is unavailable. Please try the download again.');
  const reader = res.body.getReader();
  // Some caches ignore Range and send the entire object.
  const payload = new Uint8Array(range&&res.status===200?aircraftSize:bytes);
  let offset = 0;
  for(;;){
    const {done,value} = await reader.read();
    if(done)break;
    if(offset+value.byteLength>payload.length){await reader.cancel();throw Error(damaged);}
    payload.set(value,offset);
    offset+=value.byteLength;
  }
  requireFile(offset===payload.length,damaged);
  return payload;
}

async function checkDigest(data:Uint8Array<ArrayBuffer>, expected:string){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  requireFile(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')===expected,damaged);
}

// Only for the one SHA-verified release. Forward already-deflated members
// (over 500 MB raw) into a new .sc without inflating, changing or retaining
// their geometry. Never use this path for user-provided ZIPs.
export async function aircraftPackage(section?:{key:Part;text:string},request:typeof fetch=fetch) {
  let text:string;
  let data:Uint8Array<ArrayBuffer>;
  let record:typeof details[keyof typeof details]|undefined;
  if(section){
    requireFile(Object.hasOwn(details,section.key),different);
    design(section.text,section.key);
    record=details[section.key as keyof typeof details];
    const {start,length,compressed}=record;
    const bytes=await fetchBytes(request,aircraftStore,length,'bytes='+start+'-'+(start+length-1));
    data=bytes.length===length?bytes:bytes.slice(start,start+length);
    await checkDigest(data,compressed);
    text=section.text;
  } else {
    data=await fetchBytes(request,aircraftStore,aircraftSize);
    await checkDigest(data,aircraftHash);
    const source=unzipSync(data,{filter:e=>e.name==='document.json'});
    const doc=JSON.parse(decode(source['document.json']));
    doc.name='Caribou-PT15-Work';
    // Occurrence paths in this exact file. No components removed or suppressed.
    doc.visibility={hidden_bodies:[],hidden_origin:[],hidden_sketches:[],shown_sketches:[],
      hidden_occurrences:[[591,701,702,703,704,705],[591,701,702,703,704,716],[591,701,702,703,1006,1007],[591,701,702,703,1006,1018],[591,701,702,703,1308,1309],[591,701,702,703,1308,1320],[591,701,702,703,1610,1611],[591,701,702,703,1610,1622],[591,701,702,703,1912,1913],[591,701,702,703,1912,1924],[591,701,702,703,2214,2215],[591,701,702,703,2214,2226],[2522,3686,3687,3688,3689],[2522,3686,3687,3688,3693],[2522,3686,3687,3688,4477],[2522,3686,3687,3688,4950,4951],[6627]]};
    text=JSON.stringify(doc);
  }
  const output:Uint8Array[]=[];
  const zip=new Zip((err,chunk)=>{if(err)throw err;output.push(chunk);});
  function forward(filename:string,compressed:Uint8Array,crc:number,size:number){
    const entry={filename,compression:8,crc,size,ondata:(_err:unknown,_data:Uint8Array,_last:boolean)=>{}};
    zip.add(entry);
    entry.ondata(null,compressed,true);
  }
  if(section&&record){
    forward(ref(section.key),data,record.crc,record.bytes);
    const step=new ZipDeflate(emptyStep);
    zip.add(step);step.push(new Uint8Array(),true);
  }else{
    const view=new DataView(data.buffer);
    let members=0;
    for(let p=0;view.getUint32(p,true)===0x04034b50;){
      requireFile(view.getUint16(p+6,true)===0 && view.getUint16(p+8,true)===8,damaged);
      const nameLength=view.getUint16(p+26,true);
      const filename=decode(data.subarray(p+30,p+30+nameLength));
      const start=p+30+nameLength+view.getUint16(p+28,true);
      const end=start+view.getUint32(p+18,true);
      if(filename.startsWith('blobs/')){
        forward(filename,data.subarray(start,end),view.getUint32(p+14,true),view.getUint32(p+22,true));
        members++;
      }
      p=end;
    }
    requireFile(members===11,damaged);
  }
  for(const [name,value] of [['document.json',text],['container.json','{"format":"solidcraft-container/1"}']]){
    const entry=new ZipDeflate(name);
    zip.add(entry);entry.push(enc.encode(value),true);
  }
  zip.end();
  const result=new Uint8Array(output.reduce((n,b)=>n+b.length,0));
  let offset=0;
  for(const chunk of output){result.set(chunk,offset);offset+=chunk.length;}
  return result;
}

export async function desktopPackage(name:string, text:string, request:typeof fetch=fetch) {
  const key = keys.find(k=>k===name);
  requireFile(key, different);
  design(text,key);
  const item = parts[key];
  if(records(key))return aircraftPackage({key,text},request);
  const geometry=await fetchBytes(request,store+item.hash,item.bytes);
  await verify(key,geometry);
  return zipSync({
    [ref(key)]:geometry,
    'document.json':enc.encode(text),
    'container.json':enc.encode('{"format":"solidcraft-container/1"}'),
  },{level:3});
}

export async function openDesktop(file:File) {
  requireFile(/\.sc$/i.test(file.name) && file.size>=22,invalid);
  requireFile(file.size<=64*1024*1024,'This file exceeds 64 MiB. Save just one Caribou section.');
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
    else if(name===emptyStep)requireFile(originalSize===0 && size<=8,damaged);
    else {
      const match = keys.find(k=>ref(k)===name);
      requireFile(match && !key,different);
      requireFile(originalSize===parts[match].bytes,damaged);
      key = match;
    }
    return true;
  }});
  requireFile(key && data['document.json'] && data['container.json'],different);
  requireFile(records(key)===entries.has(emptyStep),different);
  for(const [name,v] of Object.entries(data))requireFile(v.byteLength===entries.get(name),damaged);
  requireFile(JSON.parse(decode(data['container.json']))?.format==='solidcraft-container/1',invalid);
  const document = decode(data['document.json']);
  design(document,key);
  await verify(key,new Uint8Array(data[ref(key)]));
  return {name:key, document};
}

// File > Save As renames the document. Compare the actual import and assembly, not that name.
// A desktop edit works on top of the section, as the browser editor does: the timeline and
// parameters keep the base's entries and add their own, and parts and placements change only as
// Arrow's checker allows (scripts/cad/placements.mjs): new parts, more placements, moves, Make
// this one independent. Not a replacement timeline or an earlier assembly.
export function desktopChange(name:string, before:string, incoming:string) {
  const key = keys.find(k=>k===name);
  requireFile(key,different);
  const base=design(before,key), doc=design(incoming,key);
  doc.name=base.name;
  requireFile(stable(base.units)===stable(doc.units),stale);
  let layout;
  try { layout=layoutChanges(base,doc); }
  catch(e) { throw Error((e as Error).message+' '+older); }
  requireFile(base.features.every((v:unknown,i:number)=>stable(v)===stable(doc.features[i])),stale);
  requireFile(base.params.every((v:unknown,i:number)=>stable(v)===stable(doc.params[i])),stale);
  requireFile(doc.features.length>base.features.length || doc.params.length>base.params.length ||
    Object.values(layout).some(list=>list.length),
    'No new features, parameters, parts or moves found. Save your edit in SolidCraft, then choose the edited .sc file.');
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
