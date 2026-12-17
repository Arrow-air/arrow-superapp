// A design someone brings back, judged by what is inside, never by its name (decision d-63e0e).
// On the way back from SolidCraft a .sc gets renamed, zipped or unpacked: a .sc is itself a ZIP
// (document.json, container.json, blobs/, cache/), chat apps rename and zip attachments, and Safari
// unzips archives it downloads. findDesign() finds the one SolidCraft design in what arrived:
//   - the .sc under any name: a ZIP whose container.json says solidcraft-container/1;
//   - a ZIP holding such a file at most one folder down, under any name (Compress, chat apps);
//   - the files of an unpacked .sc, at the top or one folder down: zipped again, or a dropped folder.
// It runs in DesktopWorker on untrusted bytes. Each archive's directory is read and checked first
// (entry count, names, links, sizes), nothing is inflated past the size its entry declares, and a
// ZIP inside a ZIP is opened one level deep only. DesktopFile.ts then checks the design as a .sc.
import { Inflate } from 'fflate';

export const limits = {
  /** The file chosen or dropped, as it is on disk. */
  file: 64 * 1024 * 1024,
  /** Entries in one archive, or files in a dropped folder. */
  entries: 256,
  /** A .sc inside a ZIP, once inflated. */
  inner: 64 * 1024 * 1024,
  /** Everything inflated or read for one import (the largest section's geometry is 133 MiB). */
  total: 256 * 1024 * 1024,
};

/** One file of what arrived, by its path. Nothing is inflated or read before head() or read(). */
export type Item = { size: number; head: () => Promise<Uint8Array>; read: () => Promise<Uint8Array<ArrayBuffer>> };
export type Files = Map<string, Item>;
/** A file of a dropped folder, by its path inside that folder. */
export type FolderFile = { path: string; file: File };

export const notDesign = 'This isn’t a SolidCraft design. Choose the .sc file you saved in SolidCraft.';
export const damaged = 'The file is incomplete or damaged. Save a new .sc copy in SolidCraft and try again.';
const json = 'This is a JSON file, not a .sc. Choose the .sc file you saved in SolidCraft. ' +
  'If it was unzipped into a folder, zip that folder and choose the ZIP.';
const tooBig = 'This file exceeds 64 MiB. Save just one Caribou section.';
const tooLarge = 'This file is too large once unzipped to be one Caribou section. Choose the .sc file you saved in SolidCraft.';
const tooDeep = 'The design is too deep in this ZIP (a ZIP inside a ZIP, or folders inside folders). ' +
  'Unzip it and choose the .sc file itself.';
const unsafe = 'This ZIP contains a link or a path outside the ZIP, so Arrow won’t open it. Choose the .sc file you saved in SolidCraft.';
const locked = 'This ZIP is password-protected. Choose the .sc file itself.';
const unreadable = 'This ZIP uses a compression method Arrow can’t read. Choose the .sc file itself.';
const tooMany = (what:string) => `This ${what} has more than ${limits.entries} files, too many for one design. Choose the .sc file itself.`;
const several = (what:string, count:number) =>
  `This ${what} holds ${count} designs. Choose just the .sc file you want to bring back.`;

function requireFile(ok:unknown, message:string):asserts ok { if(!ok)throw Error(message); }
const utf8 = new TextDecoder();
const isZip = (b:Uint8Array) => b.length>=4 && b[0]===0x50 && b[1]===0x4b && b[2]===3 && b[3]===4;
// Directories, and what macOS and Windows add when they zip a folder.
const isJunk = (name:string) => name.endsWith('/') ||
  /(^|\/)(__MACOSX\/|\._[^/]*$|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i.test(name);
// A relative path that stays inside: no drive, leading slash, backslash, empty, . or .. part.
function safePath(name:string) {
  return name.length<=1024 && !/[\\\0]|^[a-zA-Z]:/.test(name) &&
    name.replace(/\/$/,'').split('/').every(part=>part!=='' && part!=='.' && part!=='..');
}

type Budget = { left:number };
function spend(budget:Budget, bytes:number) {
  requireFile(bytes<=budget.left, tooLarge);
  budget.left -= bytes;
}

/** The one SolidCraft design in a file or a dropped folder, as the files of a .sc by their names in it. */
export async function findDesign(input:File|FolderFile[]):Promise<Files> {
  const budget = { left:limits.total };
  let files:Files, what:string;
  if(Array.isArray(input)) {
    files = folderFiles(input,budget);
    what = 'folder';
  } else {
    requireFile(input.size<=limits.file, tooBig);
    const bytes = new Uint8Array(await input.arrayBuffer());
    // Text starting with { is JSON: SolidCraft's Save As JSON, or document.json from an unzipped .sc.
    if(!isZip(bytes))throw Error(/^\s*\{/.test(utf8.decode(bytes.subarray(0,64))) ? json : notDesign);
    files = zipFiles(bytes,budget);
    what = 'ZIP';
  }
  const {designs, deep} = await designsIn(files,false,budget);
  requireFile(designs.length<2, several(what,designs.length));
  requireFile(designs.length, deep ? tooDeep : notDesign);
  return designs[0];
}

// The container itself (container.json at the top), or else unpacked containers one folder down and,
// unless this archive was itself inside a ZIP, files at most one folder down that are containers.
// `deep` says a .sc, .zip or container.json further down was left alone, for the message.
async function designsIn(files:Files, nested:boolean, budget:Budget):Promise<{designs:Files[];deep:boolean}> {
  if(await isContainer(files,''))return {designs:[files], deep:false};
  const designs:Files[] = [], roots:string[] = [];
  let deep = false;
  for(const name of files.keys()) {
    const root = /^[^/]+\/container\.json$/.test(name) ? name.slice(0,-'container.json'.length) : undefined;
    if(root!==undefined && await isContainer(files,root)) {
      roots.push(root);
      designs.push(new Map([...files].filter(([n])=>n.startsWith(root)).map(([n,item])=>[n.slice(root.length),item])));
    }
  }
  for(const [name,item] of files) {
    if(roots.some(root=>name.startsWith(root)))continue;
    if(nested || name.split('/').length>2) {
      deep ||= /(\.sc|\.zip|(^|\/)container\.json)$/i.test(name);
      continue;
    }
    // A file that is a ZIP may be a .sc under another name. Open it, one level only.
    if(!isZip(await item.head()))continue;
    requireFile(item.size<=limits.inner, tooLarge);
    const inner = await designsIn(zipFiles(await item.read(),budget),true,budget);
    designs.push(...inner.designs);
    deep ||= inner.deep;
  }
  return {designs, deep};
}

// SolidCraft's marker: a small container.json with format solidcraft-container/1.
async function isContainer(files:Files, root:string) {
  const marker = files.get(root+'container.json');
  if(!marker || marker.size>512)return false;
  try { return JSON.parse(utf8.decode(await marker.read()))?.format==='solidcraft-container/1'; }
  catch { return false; }
}

function folderFiles(list:FolderFile[], budget:Budget):Files {
  requireFile(list.length<=limits.entries, tooMany('folder'));
  const files:Files = new Map();
  for(const {path,file} of list) {
    requireFile(typeof path==='string' && safePath(path) && file instanceof File, unsafe);
    requireFile(!files.has(path), damaged);
    if(isJunk(path))continue;
    files.set(path,{
      size:file.size,
      head:async()=>new Uint8Array(await file.slice(0,4).arrayBuffer()),
      read:async()=>{
        spend(budget,file.size);
        const data = new Uint8Array(await file.arrayBuffer());
        requireFile(data.length===file.size, damaged);
        return data;
      },
    });
  }
  return files;
}

type Entry = { method:number; flags:number; compressed:number; size:number; data:number };

// The archive's central directory, read and checked before anything is inflated. ZIP64 is read too:
// some tools write it for small files.
function zipFiles(zip:Uint8Array<ArrayBuffer>, budget:Budget):Files {
  const view = new DataView(zip.buffer,zip.byteOffset,zip.byteLength);
  const u16 = (at:number) => view.getUint16(at,true), u32 = (at:number) => view.getUint32(at,true);
  const u64 = (at:number) => Number(view.getBigUint64(at,true));
  // The end record: the last 22 bytes, or further back by the length of an archive comment.
  let end = zip.length-22;
  while(end>0 && end>zip.length-22-0xffff && u32(end)!==0x06054b50)end--;
  requireFile(end>=0 && u32(end)===0x06054b50 && u16(end+4)===0 && u16(end+6)===0, damaged);
  let count = u16(end+10), at = u32(end+16);
  if(count===0xffff || at===0xffffffff) {
    requireFile(end>=20 && u32(end-20)===0x07064b50, damaged);
    const record = u64(end-12);
    requireFile(record<=end-76 && u32(record)===0x06064b50, damaged);
    count = u64(record+32);
    at = u64(record+48);
  }
  requireFile(count<=limits.entries, tooMany('ZIP'));
  const files:Files = new Map(), names = new Set<string>();
  for(let i=0;i<count;i++) {
    requireFile(at+46<=end && u32(at)===0x02014b50, damaged);
    const flags = u16(at+8), method = u16(at+10), extra = at+46+u16(at+28), extraEnd = extra+u16(at+30);
    const next = extraEnd+u16(at+32);
    requireFile(next<=end, damaged);
    const name = utf8.decode(zip.subarray(at+46,extra));
    let compressed = u32(at+20), size = u32(at+24), local = u32(at+42);
    // ZIP64 extra field: the size, compressed size and offset that didn't fit, in that order.
    const wide = [size,compressed,local].filter(v=>v===0xffffffff).length;
    if(wide) {
      let field = extra;
      while(field+4<=extraEnd && u16(field)!==1)field += 4+u16(field+2);
      requireFile(field+4<=extraEnd && field+4+8*wide<=Math.min(extraEnd,field+4+u16(field+2)), damaged);
      let value = field+4;
      if(size===0xffffffff){size = u64(value);value += 8;}
      if(compressed===0xffffffff){compressed = u64(value);value += 8;}
      if(local===0xffffffff)local = u64(value);
    }
    // A symbolic link keeps its file type in the top bits of the external attributes (Unix).
    requireFile(safePath(name) && (u32(at+38)>>>16 & 0o170000)!==0o120000, unsafe);
    requireFile(!names.has(name), damaged);
    names.add(name);
    requireFile(!(flags & 1), locked);
    // The data follows the local header, whose name and extra field have lengths of their own.
    requireFile(local+30<=zip.length && u32(local)===0x04034b50, damaged);
    const data = local+30+u16(local+26)+u16(local+28);
    requireFile(data+compressed<=zip.length, damaged);
    const entry = {method, flags, compressed, size, data};
    if(!isJunk(name))files.set(name,{
      size,
      head:async()=>peek(zip,entry),
      read:async()=>{ spend(budget,size); return inflate(zip,entry); },
    });
    at = next;
  }
  return files;
}

// Inflate one entry, never past the size it declares: a ZIP bomb stops there.
function inflate(zip:Uint8Array<ArrayBuffer>, entry:Entry):Uint8Array<ArrayBuffer> {
  const input = zip.subarray(entry.data,entry.data+entry.compressed);
  if(entry.method===0) {
    requireFile(entry.compressed===entry.size, damaged);
    return input.slice();
  }
  requireFile(entry.method===8, unreadable);
  const out = new Uint8Array(entry.size);
  let at = 0;
  const inflater = new Inflate(chunk=>{
    requireFile(at+chunk.length<=out.length, damaged);
    out.set(chunk,at);
    at += chunk.length;
  });
  try {
    for(let p=0;p<input.length;p+=16384)inflater.push(input.subarray(p,p+16384),p+16384>=input.length);
  } catch(e) {
    // fflate's own errors carry a code: the stream itself is broken.
    throw e instanceof Error && !('code' in e) ? e : Error(damaged);
  }
  requireFile(at===out.length, damaged);
  return out;
}

// The first four bytes of an entry, to tell a ZIP from anything else without inflating the rest.
function peek(zip:Uint8Array<ArrayBuffer>, entry:Entry):Uint8Array {
  const input = zip.subarray(entry.data,entry.data+Math.min(entry.compressed,65536));
  if(entry.method===0)return input.slice(0,4);
  if(entry.method!==8)return new Uint8Array(0);
  const first = new Uint8Array(4);
  let got = 0;
  const inflater = new Inflate(chunk=>{
    const part = chunk.subarray(0,4-got);
    first.set(part,got);
    got += part.length;
  });
  try {
    for(let p=0;p<input.length && got<4;p+=1024)inflater.push(input.subarray(p,p+1024));
  } catch { /* not a deflate stream: not a ZIP */ }
  return first.subarray(0,got);
}
