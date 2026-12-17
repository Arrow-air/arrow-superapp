// A design brought back under any name, zipped or unpacked (DesktopArchive.ts, decision d-63e0e):
// each shape people actually send is found by its content, and everything else gets a plain refusal
// before anything large is inflated.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync, strFromU8, strToU8, zipSync } from 'fflate';
import { findDesign, limits } from '../../../src/modules/cad/DesktopArchive.ts';

const step = 'blobs/'+'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106'+'.step';
const document = '{"format":"solidcraft/93","name":"Mounts","features":[],"params":[]}';
const marker = '{"format":"solidcraft-container/1"}';
// A SolidCraft .sc as SolidCraft writes it: a ZIP of the design, its marker, the geometry and caches.
const contents = (prefix='') => ({
  [prefix+'document.json']:strToU8(document), [prefix+'container.json']:strToU8(marker),
  [prefix+step]:strToU8('ISO-10303-21; the original geometry'), [prefix+'cache/model.json']:strToU8('{}'),
});
const sc = zipSync(contents(),{level:6});
const file = (bytes,name='design.sc') => new File([bytes],name);
const zip = (entries,level=6) => file(zipSync(entries,{level}),'download.zip');
async function found(input) {
  const files = await findDesign(input);
  return {names:[...files.keys()].sort(), document:strFromU8(await files.get('document.json').read()),
    step:strFromU8(await files.get(step).read())};
}
const expected = {names:['cache/model.json','container.json','document.json',step].sort(), document,
  step:'ISO-10303-21; the original geometry'};
// Each refusal, by the start of what the person reads.
const refusal = text => ({message:new RegExp('^'+text)});
const message = {
  notDesign:{message:/^This isn’t a SolidCraft design\. Choose the \.sc file you saved in SolidCraft\.$/},
  json:refusal('This is a JSON file, not a \\.sc\\.'), tooDeep:refusal('The design is too deep in this ZIP'),
  several:(n,what='ZIP')=>refusal('This '+what+' holds '+n+' designs\\. Choose just the \\.sc file'),
  tooLarge:refusal('This file is too large once unzipped'), unsafe:refusal('This ZIP contains a link or a path outside the ZIP'),
  locked:refusal('This ZIP is password-protected'), damaged:refusal('The file is incomplete or damaged'),
  tooMany:what=>refusal('This '+what+' has more than 256 files, too many for one design'),
};

// A ZIP written field by field, so a test can set what fflate won't: flags, attributes, method,
// the declared size, and ZIP64. `data` is stored as given (already deflated for method 8).
function rawZip(entries,{zip64=false}={}) {
  const parts=[], central=[];
  let offset=0;
  for(const {name,data=new Uint8Array(0),size=data.length,method=0,flags=0,attrs=0} of entries) {
    const n=strToU8(name);
    const local=new Uint8Array(30+n.length), l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,flags,true);l.setUint16(8,method,true);
    l.setUint32(18,data.length,true);l.setUint32(22,size,true);l.setUint16(26,n.length,true);local.set(n,30);
    const extra=new Uint8Array(zip64?28:0), x=new DataView(extra.buffer);
    if(zip64){x.setUint16(0,1,true);x.setUint16(2,24,true);x.setBigUint64(4,BigInt(size),true);
      x.setBigUint64(12,BigInt(data.length),true);x.setBigUint64(20,BigInt(offset),true);}
    const entry=new Uint8Array(46+n.length+extra.length), c=new DataView(entry.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,3<<8|20,true);c.setUint16(6,20,true);c.setUint16(8,flags,true);
    c.setUint16(10,method,true);c.setUint32(20,zip64?0xffffffff:data.length,true);c.setUint32(24,zip64?0xffffffff:size,true);
    c.setUint16(28,n.length,true);c.setUint16(30,extra.length,true);c.setUint32(38,attrs,true);
    c.setUint32(42,zip64?0xffffffff:offset,true);entry.set(n,46);entry.set(extra,46+n.length);
    parts.push(local,data);central.push(entry);
    offset+=local.length+data.length;
  }
  const size=central.reduce((t,c)=>t+c.length,0), tail=[];
  if(zip64){
    const record=new Uint8Array(56), r=new DataView(record.buffer);
    r.setUint32(0,0x06064b50,true);r.setBigUint64(4,44n,true);r.setUint16(12,45,true);r.setUint16(14,45,true);
    r.setBigUint64(24,BigInt(entries.length),true);r.setBigUint64(32,BigInt(entries.length),true);
    r.setBigUint64(40,BigInt(size),true);r.setBigUint64(48,BigInt(offset),true);
    const locator=new Uint8Array(20), l=new DataView(locator.buffer);
    l.setUint32(0,0x07064b50,true);l.setBigUint64(8,BigInt(offset+size),true);l.setUint32(16,1,true);
    tail.push(record,locator);
  }
  const end=new Uint8Array(22), e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,zip64?0xffff:entries.length,true);e.setUint16(10,zip64?0xffff:entries.length,true);
  e.setUint32(12,zip64?0xffffffff:size,true);e.setUint32(16,zip64?0xffffffff:offset,true);
  return new Uint8Array(Buffer.concat([...parts,...central,...tail,end]));
}
const stored = (files,prefix='') => Object.entries(files).map(([name,data])=>({name:prefix+name,data}));

// A deflate stream that inflates to "PK\3\4" and then 258-byte copies, 13 bits each in one fixed
// Huffman block: `units` × 8 copies, about 2 KiB out for every 13 bytes in.
function deflateBomb(units) {
  const bits=[], code=(value,length)=>{ for(let i=length-1;i>=0;i--)bits.push(value>>i & 1); };
  bits.push(1,1,0);
  for(const b of [0x50,0x4b,3,4])code(0x30+b,8);
  for(let i=0;i<9;i++){code(0b11000101,8);code(0,5);}
  const packed=new Uint8Array(bits.length/8);
  bits.forEach((b,i)=>{packed[i>>3]|=b<<(i&7);});
  // 3 + 32 + 13 bits end on a byte boundary; from there every 8 copies are the same 13 bytes.
  const out=new Uint8Array(6+13*units+1);
  out.set(packed.subarray(0,6));
  for(let i=0;i<units;i++)out.set(packed.subarray(6,19),6+13*i);
  return out;
}

test('desktop any name: the .sc itself opens under any name or extension, judged by its content',async()=>{
  for(const name of ['battery-guides-cable-cut.sc','battery-guides-cable-cut.zip','battery-guides-cable-cut',
    'battery-guides-cable-cut.sc.download','document.json'])
    assert.deepEqual(await found(file(sc,name)),expected,name);
  // ZIP64, which some tools write even for small files.
  assert.deepEqual(await found(file(rawZip(stored(contents()),{zip64:true}))),expected);
});

test('desktop any name: a zipped .sc opens: Compress, a folder of it, a chat app\'s ZIP, a renamed .sc inside',async()=>{
  const appleDouble=strToU8('Mac OS X        resource fork');
  for(const [label,entries] of [
    ['.sc.zip',{'battery-guides-cable-cut.sc':sc,'__MACOSX/._battery-guides-cable-cut.sc':appleDouble}],
    ['folder',{'From Julius/':new Uint8Array(0),'From Julius/battery-guides-cable-cut.sc':sc,'From Julius/.DS_Store':strToU8('x'),
      '__MACOSX/From Julius/._battery-guides-cable-cut.sc':appleDouble}],
    ['with other files',{'battery-guides-cable-cut.sc':sc,'photo.png':strToU8('\x89PNG\r\n'),'notes.txt':strToU8('PK is not enough')}],
    ['renamed inside',{'attachment.zip':sc,'readme.txt':strToU8('see attachment')}],
  ]) for(const level of [0,6])assert.deepEqual(await found(zip(entries,level)),expected,label+' level '+level);
});

test('desktop any name: an unpacked .sc opens: its folder or its files zipped again, or dropped as a folder',async()=>{
  const folder={...contents('battery-guides-cable-cut/'),'battery-guides-cable-cut/blobs/':new Uint8Array(0),
    'battery-guides-cable-cut/.DS_Store':strToU8('x'),'__MACOSX/battery-guides-cable-cut/._document.json':strToU8('x')};
  assert.deepEqual(await found(zip(folder)),expected,'zipped folder');
  assert.deepEqual(await found(zip({...contents(),'blobs/':new Uint8Array(0),'cache/':new Uint8Array(0)})),expected,'files at the top');
  const dropped=prefix=>Object.entries(contents(prefix)).map(([path,data])=>({path,file:new File([data],path.split('/').pop())}));
  assert.deepEqual(await found(dropped('')),expected,'the unzipped folder dropped');
  assert.deepEqual(await found([...dropped('battery-guides-cable-cut/'),{path:'.DS_Store',file:new File(['x'],'.DS_Store')}]),
    expected,'the folder holding it dropped');
  assert.deepEqual(await found([{path:'battery-guides-cable-cut.sc',file:new File([sc],'battery-guides-cable-cut.sc')}]),
    expected,'a folder holding the .sc dropped');
});

test('desktop any name: more than one design, or one packed too deep, is refused by name',async()=>{
  await assert.rejects(findDesign(zip({'a.sc':sc,'b.sc':sc})),message.several(2));
  await assert.rejects(findDesign(zip({'copy.sc':sc,...contents('unzipped/')})),message.several(2));
  await assert.rejects(findDesign(zip({...contents('one/'),...contents('two/'),'three/x.zip':sc})),message.several(3));
  await assert.rejects(findDesign(Object.entries({...contents('a/'),'b.sc':sc}).map(([path,data])=>({path,file:new File([data],'f')}))),
    message.several(2,'folder'));
  // Three deep: a .sc in a ZIP in a ZIP (and further), a .sc two folders down, an unpacked .sc two
  // folders down. One ZIP inside the file is opened, never a second.
  await assert.rejects(findDesign(zip({'mid.zip':zipSync({'x.sc':sc})})),message.tooDeep);
  await assert.rejects(findDesign(zip({'outer.zip':zipSync({'inner.zip':zipSync({'x.sc':sc})})})),message.tooDeep);
  await assert.rejects(findDesign(zip({'Downloads/Julius/x.sc':sc})),message.tooDeep);
  await assert.rejects(findDesign(zip(contents('Downloads/x/'))),message.tooDeep);
});

test('desktop any name: files that aren\'t a SolidCraft design say so',async()=>{
  await assert.rejects(findDesign(file(strToU8('\x89PNG\r\n\x1a\n not a design'),'design.sc')),message.notDesign);
  await assert.rejects(findDesign(file(new Uint8Array(0))),message.notDesign);
  await assert.rejects(findDesign(file(strToU8('PK'))),message.notDesign);
  await assert.rejects(findDesign(zip({'photo.png':strToU8('\x89PNG'),'notes.txt':strToU8('hello')})),message.notDesign);
  await assert.rejects(findDesign(zip({...contents(),'container.json':strToU8('{"format":"other-container/1"}')})),message.notDesign);
  await assert.rejects(findDesign(zip({'document.json':strToU8(document),[step]:strToU8('geometry')})),message.notDesign);
  for(const text of [document,'\uFEFF  {"format":"solidcraft-container/1"}'])
    await assert.rejects(findDesign(file(strToU8(text),'document.json')),message.json);
  await assert.rejects(findDesign([{path:'notes.txt',file:new File(['hello'],'notes.txt')}]),message.notDesign);
});

test('desktop any name: links, paths outside the ZIP, passwords and broken archives are refused',async()=>{
  for(const name of ['../document.json','/document.json','C:/design/document.json','folder\\document.json','a//b.sc','./x.sc'])
    await assert.rejects(findDesign(file(rawZip([...stored(contents()),{name,data:strToU8('x')}]))),message.unsafe,name);
  const link=(0o120777<<16)>>>0;
  await assert.rejects(findDesign(file(rawZip([...stored(contents()),{name:'shortcut.sc',data:strToU8('/etc/passwd'),attrs:link}]))),message.unsafe);
  await assert.rejects(findDesign([{path:'../x.sc',file:new File([sc],'x.sc')}]),message.unsafe);
  await assert.rejects(findDesign(file(rawZip(stored(contents()).map(e=>({...e,flags:1}))))),message.locked);
  await assert.rejects(findDesign(file(rawZip([...stored(contents()),...stored(contents())]))),message.damaged);
  await assert.rejects(findDesign(file(sc.subarray(0,sc.length-30))),message.damaged);
  const tooMany=Object.fromEntries(Array.from({length:limits.entries+1},(_,i)=>['f'+i+'.txt',strToU8('x')]));
  await assert.rejects(findDesign(zip(tooMany)),message.tooMany('ZIP'));
  await assert.rejects(findDesign(Object.keys(tooMany).map(path=>({path,file:new File(['x'],path)}))),message.tooMany('folder'));
});

test('desktop any name: limits hold before inflating, and a ZIP bomb stops at the size it declares',async()=>{
  // The file itself: over 64 MiB is refused before it is read.
  await assert.rejects(findDesign(new File([new Uint8Array(limits.file+1)],'big.sc')),refusal('This file exceeds 64 MiB'));
  // A .sc inside a ZIP that says it is larger than any design: refused before inflating (its data
  // is not even a deflate stream).
  const zipHead=new Uint8Array([0x50,0x4b,3,4]);
  await assert.rejects(findDesign(file(rawZip([{name:'x.sc',data:zipHead,size:limits.inner+1}]))),message.tooLarge);
  await assert.rejects(findDesign(file(rawZip([{name:'x.sc',data:zipHead,size:0x7fffffff}]))),message.tooLarge);
  // A ZIP bomb that lies: 32 MiB of a "ZIP" behind a declared 4 KiB stops at 4 KiB.
  const bomb=new Uint8Array(32*1024*1024);bomb.set(zipHead);
  await assert.rejects(findDesign(file(rawZip([{name:'x.sc',data:deflateSync(bomb),size:4096,method:8}]))),message.damaged);
  // And stops right there: 2 GiB behind a declared 4 KiB is refused in milliseconds; inflating it all
  // (and dropping the rest) takes over 3 s.
  const large=file(rawZip([{name:'x.sc',data:deflateBomb(1040000),size:4096,method:8}])), started=Date.now();
  await assert.rejects(findDesign(large),message.damaged);
  assert(Date.now()-started<1000,'the bomb was inflated past its declared size ('+(Date.now()-started)+' ms)');
  // One byte past its size is enough to refuse it, for the design's own files too.
  const doc=strToU8(document);
  await assert.rejects((async()=>(await findDesign(file(rawZip([...stored(contents()).filter(e=>e.name!=='document.json'),
    {name:'document.json',data:deflateSync(doc),size:doc.length-1,method:8}])))).get('document.json').read())(),message.damaged);
  // Everything read for one file counts toward one total.
  const total=limits.total;
  limits.total=sc.length+200;
  try { await assert.rejects(findDesign(zip({'a.sc':sc,'b.sc':sc})),message.tooLarge); }
  finally { limits.total=total; }
  // A compression method Arrow doesn't read.
  await assert.rejects((async()=>(await findDesign(file(rawZip([...stored(contents()).filter(e=>e.name!=='document.json'),
    {name:'document.json',data:strToU8(document),method:12}])))).get('document.json').read())(),refusal('This ZIP uses a compression method Arrow can’t read'));
});
