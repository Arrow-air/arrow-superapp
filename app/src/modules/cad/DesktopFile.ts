// Only the reviewed Caribou imports. A file never chooses a URL, repository or write path.
// ZIP and STEP bytes are processed in a disposable worker, not in Vue, Git or IndexedDB.
import { Zip, ZipDeflate, unzipSync, zipSync } from 'fflate';
import { damaged, findDesign, notDesign, type FolderFile } from './DesktopArchive.ts';
import { findLinks, isLink, linkedSketches } from '../../../scripts/cad/design-links.mjs';
import { layoutChanges } from '../../../scripts/cad/placements.mjs';
import solidcraft from '../../../scripts/cad/solidcraft.json' with { type: 'json' };

import { detailRelease, nativeKeys, releaseByHash, sectionObjects, type Detail, type DetailKey, type Release } from './releases.ts';

export const emptyStep='blobs/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.step';
const assemblies='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-assemblies-v1/sha256/';
// Each section's accepted objects: its import in each complete release (releases.ts). A native
// section is in the releases that have it (Longshot: the 17 Dec one only).
export const parts = Object.fromEntries(
  [...nativeKeys,'frame','mounts-and-guides','landing-gear'].map(key=>[key,sectionObjects(key)]),
) as Record<DetailKey|'frame'|'mounts-and-guides'|'landing-gear',{hash:string;bytes:number}[]>;
type Part = keyof typeof parts;
const store = 'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/';
const MAX = 8 * 1024 * 1024;
const enc = new TextEncoder();
const decode = (v:Uint8Array) => new TextDecoder('utf-8',{fatal:true}).decode(v);
const different = 'This isn’t a supported Caribou section. Download a section here and edit that copy.';
const stale = 'This copy doesn’t match the current parts or placements. Keep your file, download a fresh copy and reapply the edit.';
const older = 'If this copy is older than the section here, download a fresh copy and reapply the edit.';
const unsupported = 'Keep the original assembly and add features to it. External files and replacement imports aren’t supported.';
const records=(key:Part)=>(nativeKeys as string[]).includes(key);
const refOf = (key:Part, hash:string) => 'blobs/'+hash+(records(key)?'.records':'.step');
const refs = (key:Part) => parts[key].map(o=>refOf(key,o.hash));
// The object a section's import names, if it is one of that section's accepted objects.
function objectOf(key:Part, first:any) {
  const name = records(key) ? first?.records_blob : first?.step_blob;
  return parts[key].find(o=>refOf(key,o.hash)===name);
}
export function matchesSection(key:Part, first:any) {
  return first?.type==='import' && first.step==='' && first.records==null && !!objectOf(key,first) && (records(key)
    ? first.step_blob===emptyStep && Array.isArray(first.link_faces)
    : first.records_blob===undefined && first.link_faces===undefined);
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

async function verify(expected:{hash:string;bytes:number}, data:Uint8Array<ArrayBuffer>) {
  requireFile(data.length===expected.bytes, damaged);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  requireFile(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')===expected.hash,
    'The original geometry changed. Download a fresh copy and add your edits without replacing the import.');
}

async function fetchBytes(request:typeof fetch,url:string,bytes:number,range?:string,whole=bytes) {
  const res = await request(url,{headers:range?{Range:range}:undefined,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  requireFile(res.ok && !!res.body,'The model is unavailable. Please try the download again.');
  const reader = res.body.getReader();
  // Some caches ignore Range and send the entire object.
  const payload = new Uint8Array(range&&res.status===200?whole:bytes);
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

// Only for a SHA-verified complete release (releases.ts). Forward already-deflated members
// (over 500 MB raw) into a new .sc without inflating, changing or retaining
// their geometry. Never use this path for user-provided ZIPs. The whole
// aircraft (release `hash`) opens with `hidden` placements hidden (aircraftView.ts).
export async function aircraftPackage(section?:{key:Part;text:string},request:typeof fetch=fetch,hidden:number[][]=[],hash='') {
  let text:string;
  let data:Uint8Array<ArrayBuffer>;
  let record:Detail|undefined;
  let release:Release|undefined;
  if(section){
    requireFile(records(section.key),different);
    const doc=design(section.text,section.key);
    // The release holding this document's own record.
    const found=detailRelease(section.key,String(doc.features[0].records_blob).slice(6,-8));
    requireFile(found,different);
    ({release,detail:record}=found);
    const {start,length,compressed}=record;
    const bytes=await fetchBytes(request,assemblies+release.hash,length,'bytes='+start+'-'+(start+length-1),release.bytes);
    data=bytes.length===length?bytes:bytes.slice(start,start+length);
    await checkDigest(data,compressed);
    text=section.text;
  } else {
    release=releaseByHash(hash);
    requireFile(release,'Choose a published release of the aircraft.');
    data=await fetchBytes(request,assemblies+release.hash,release.bytes);
    await checkDigest(data,release.hash);
    const source=unzipSync(data,{filter:e=>e.name==='document.json'});
    const doc=JSON.parse(decode(source['document.json']));
    doc.name='Caribou-PT15-Work';
    // Occurrence paths in this exact file. No components removed or suppressed.
    const occurrences=new Set((doc.occurrences??[]).map((o:{id:number})=>o.id));
    requireFile(hidden.every(p=>p.length && p.every(id=>occurrences.has(id))),damaged);
    doc.visibility={hidden_bodies:[],hidden_origin:[],hidden_sketches:[],shown_sketches:[],
      hidden_occurrences:hidden.map(p=>[...p])};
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
    forward(refOf(section.key,record.records),data,record.crc,record.bytes);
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
    // The three STEP imports, SolidCraft's empty STEP and one record per native section.
    requireFile(members===4+Object.keys(release.details).length,damaged);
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
  const doc = design(text,key);
  if(records(key))return aircraftPackage({key,text},request);
  const item = objectOf(key,doc.features[0])!;
  const geometry=await fetchBytes(request,store+item.hash,item.bytes);
  await verify(item,geometry);
  return zipSync({
    [refOf(key,item.hash)]:geometry,
    'document.json':enc.encode(text),
    'container.json':enc.encode('{"format":"solidcraft-container/1"}'),
  },{level:3});
}

// A .sc under any name, zipped, or unpacked (DesktopArchive.ts finds the one design in it), then
// the same checks whatever the wrapping: SolidCraft's files only, sizes before anything is read,
// the original import with its geometry byte for byte, and the design rules above.
export async function openDesktop(input:File|FolderFile[]) {
  const files = await findDesign(input);
  requireFile(files.size<=64,damaged);
  let key:Part|undefined;
  for(const [name,{size}] of files) {
    // SolidCraft's disposable preview and mesh caches are never read.
    if(/^cache\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(name))continue;
    if(name==='document.json')requireFile(size<=MAX,damaged);
    else if(name==='container.json')requireFile(size<=512,damaged);
    else if(name===emptyStep)requireFile(size===0,damaged);
    else {
      const match = keys.find(k=>refs(k).includes(name));
      requireFile(match && !key,different);
      requireFile(parts[match].some(o=>refOf(match,o.hash)===name && o.bytes===size),damaged);
      key = match;
    }
  }
  requireFile(key && files.has('document.json') && files.has('container.json'),different);
  requireFile(records(key)===files.has(emptyStep),different);
  const read = (name:string) => files.get(name)!.read();
  const marker = await read('container.json');
  let format:unknown;
  try { format = JSON.parse(decode(marker))?.format; } catch { /* not JSON: not SolidCraft's marker */ }
  requireFile(format==='solidcraft-container/1',notDesign);
  const document = decode(await read('document.json'));
  const doc = design(document,key);
  // The package's geometry must be the object its own document names.
  const item = objectOf(key,doc.features[0])!;
  requireFile(files.has(refOf(key,item.hash)),different);
  await verify(item,await read(refOf(key,item.hash)));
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
