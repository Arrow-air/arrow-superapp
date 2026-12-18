import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { desktopChange, desktopPackage, openDesktop } from '../../../src/modules/cad/DesktopFile.ts';
import { pin } from '../solidcraft.mjs';

// The 17 Dec mounts import (Julius's STEP, releases.ts): its object and size.
const hash='d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1', size=1449435;
const path='blobs/'+hash+'.step', section='mounts-and-guides';
const base={format:'solidcraft/92',name:'Original',params:[],occurrences:[{id:11,component:7}],body_components:{guide:7},
  features:[{id:1,type:'import',file:'original.step',step_blob:path,step:''}]};
const input={...base,name:'Save As',features:[...base.features,{id:2,type:'scale',factor:1.01}]};
const change=doc=>desktopChange(section,JSON.stringify(base),JSON.stringify(doc));
test('desktop: save as adds a feature without changing the original reference or section name',()=>{
  assert.deepEqual(JSON.parse(change(input)),{...input,name:base.name});
  assert.throws(()=>change({...base,name:'Save As'}),/No new features/);
});
test('desktop: designs from the pinned SolidCraft or an older one open; a newer one names both releases',()=>{
  for(const format of ['solidcraft/1','solidcraft/'+pin.format])
    assert.equal(JSON.parse(change({...input,format})).format,format);
  const newer=pin.format+1;
  assert.throws(()=>change({...input,format:'solidcraft/'+newer}),{message:
    `This file was saved by a newer SolidCraft (format ${newer}). Arrow runs SolidCraft ${pin.version} (format ${pin.format}) `+
    'and updates daily. Try again after the next update, or make the change in the browser editor.'});
  for(const format of ['solidcraft/092','freecad/1',undefined])
    assert.throws(()=>change({...input,format}),{message:
      `This file needs a design saved by SolidCraft ${pin.version} or older. Try the browser editor instead.`});
});
test('desktop: new parts, moves and independent placements import as the checker accepts them',()=>{
  const fixture=name=>readFileSync(new URL('fixtures/caribou-pt15/'+name,import.meta.url),'utf8');
  const original=fixture('mounts-and-guides.json');
  for(const name of ['mounts-new-part.json','mounts-more-parts.json','mounts-independent.json'])
    assert.deepEqual(JSON.parse(desktopChange(section,original,fixture(name))),JSON.parse(fixture(name)),name);
  // A move alone is a change: the whole section 12.5 mm up.
  const moved=JSON.parse(original);
  moved.occurrences[0].transform[3][2]=12.5;
  assert.equal(JSON.parse(desktopChange(section,original,JSON.stringify(moved))).occurrences[0].transform[3][2],12.5);
});
test('desktop: deleted placements, changed body maps and rewritten history are refused',()=>{
  for(const [patch,message] of [[{occurrences:[]},/Keep the original placements\. If this copy is older/],
    [{body_components:{guide:8}},/STEP offsets/],[{features:[{...base.features[0],file:'wrong.step'},input.features[1]]},/placements/]])
    assert.throws(()=>change({...input,...patch}),message);
});
test('desktop: reject external links, nested files, duplicate IDs and extra imports',()=>{
  for(const feature of [{id:2,type:'import'},{id:1,type:'scale'},{id:2,type:'scale',input:{file:'other.step'}}])
    assert.throws(()=>change({...input,features:[...base.features,feature]}));
  assert.throws(()=>change({...input,links:{side:'elsewhere'}}));
});
test('desktop: a sketch linked to the model\'s edges is refused by name, with Break Link; after Break Link it imports',()=>{
  const fixture=name=>readFileSync(new URL('fixtures/caribou-pt15/'+name,import.meta.url),'utf8');
  const original=fixture('mounts-and-guides.json'), linked=JSON.parse(fixture('mounts-cut-linked.json'));
  const fix='right-click one of its projected (purple) edges and choose Break Link (the shape doesn’t change), then save '+
    'and import again. Turning off “Project face edges into new sketches” in SolidCraft’s preferences avoids this.';
  const message=named=>named+' linked to edges of the model, and Arrow can’t check linked sketches yet. In SolidCraft, edit ';
  assert.throws(()=>desktopChange(section,original,JSON.stringify(linked)),
    {message:message('Sketch “Cable path opening sketch” is')+'the sketch, '+fix});
  const two={...linked,features:[...linked.features,{...linked.features[1],id:47,name:'  '}]};
  assert.throws(()=>desktopChange(section,original,JSON.stringify(two)),
    {message:message('Sketches “Cable path opening sketch”, “Sketch” are')+'each one, '+fix});
  // A link anywhere but a sketch keeps the general refusal.
  for(const patch of [{links:['../power.sc']},{features:[...linked.features.slice(0,2),{...linked.features[2],linked:true}]}])
    assert.throws(()=>desktopChange(section,original,JSON.stringify({...linked,...patch})),{message:/^Keep the original assembly/});
  const converted=JSON.parse(desktopChange(section,original,fixture('mounts-cut-unlinked.json')));
  assert.deepEqual(converted.features.map(f=>f.type),['import','sketch','extrude']);
});
test('desktop: only pinned storage paths can be fetched and downloads require the original size',async()=>{
  let calls=0;
  const request=async(url,opts)=>{
    calls++;
    assert.equal(url,'https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/'+hash);
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    return new Response('short',{headers:{'content-length':'5'}});
  };
  await assert.rejects(desktopPackage(section,JSON.stringify(base).replace(hash,'0'.repeat(64)),request));
  assert.equal(calls,0);
  await assert.rejects(desktopPackage(section,JSON.stringify(base),request));
  assert.equal(calls,1);
});
test('desktop: a .sc renamed, zipped or unpacked gets every check a .sc gets',async()=>{
  const files=(doc,prefix='')=>({[prefix+'container.json']:strToU8('{"format":"solidcraft-container/1"}'),
    [prefix+'document.json']:strToU8(JSON.stringify(doc)),[prefix+path]:new Uint8Array(size),
    [prefix+'cache/thumbnail.png']:strToU8('not read')});
  const sc=doc=>zipSync(files(doc),{level:1});
  const shapes=doc=>[
    ['renamed',new File([sc(doc)],'Caribou-mounts-and-guides.zip')],
    ['no extension',new File([sc(doc)],'Caribou-mounts-and-guides')],
    ['zipped',new File([zipSync({'Caribou-mounts-and-guides.sc':sc(doc)})],'Caribou-mounts-and-guides.sc.zip')],
    ['zipped in a folder',new File([zipSync({'From Julius/Caribou.sc':sc(doc),'__MACOSX/From Julius/._Caribou.sc':strToU8('x')})],'a.zip')],
    ['unpacked, zipped again',new File([zipSync(files(doc,'Caribou-mounts-and-guides/'))],'Caribou-mounts-and-guides.zip')],
    ['dropped folder',Object.entries(files(doc)).map(([p,data])=>({path:p,file:new File([data],p.split('/').pop())}))],
  ];
  // Fake geometry of the right size: each shape gets as far as the last check, the original geometry's hash.
  for(const [label,file] of shapes(input))await assert.rejects(openDesktop(file),/original geometry changed/,label);
  // The design's own rules hold inside any wrapping.
  for(const [label,file] of shapes({...input,features:[...input.features,{id:3,type:'import'}]}))
    await assert.rejects(openDesktop(file),/Keep the original assembly/,label);
  // In an unpacked folder, only SolidCraft's files, as in a .sc.
  await assert.rejects(openDesktop(new File([zipSync({...files(input,'x/'),'x/notes.txt':strToU8('mine')})],'x.zip')),
    /isn’t a supported Caribou section/);
});
test('desktop: reject arbitrary archives, path traversal and a tampered STEP even at the expected size',async()=>{
  const file=data=>new File([zipSync(data,{level:1})],'example.sc');
  await assert.rejects(openDesktop(new File(['not CAD'],'wrong.sc')));
  await assert.rejects(openDesktop(file({'../document.json':strToU8('{}')})));
  await assert.rejects(openDesktop(file({'container.json':strToU8('{"format":"solidcraft-container/1"}'),
    'document.json':strToU8(JSON.stringify(input)),[path]:new Uint8Array(size)})),/original geometry changed/);
});
test('desktop: the 16 Dec objects are no published geometry; a mixed package is refused',async()=>{
  // The 16 Dec mounts import (dropped 18 Dec, Caribou #86): its document is refused before any download,
  // and a package holding its object opens as no Caribou section.
  const old='4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106', oldSize=2883878;
  const oldDoc=JSON.stringify({...base,features:[{...base.features[0],step_blob:'blobs/'+old+'.step'}]});
  await assert.rejects(desktopPackage(section,oldDoc,async()=>assert.fail('fetched')),/Keep the original assembly/);
  const file=data=>new File([zipSync(data,{level:1})],'example.sc');
  await assert.rejects(openDesktop(file({'container.json':strToU8('{"format":"solidcraft-container/1"}'),
    'document.json':strToU8(oldDoc),['blobs/'+old+'.step']:new Uint8Array(oldSize)})),/isn’t a supported Caribou section/);
  // The 16 Dec object under a 17 Dec document: the document names geometry the package doesn't hold.
  await assert.rejects(openDesktop(file({'container.json':strToU8('{"format":"solidcraft-container/1"}'),
    'document.json':strToU8(JSON.stringify(base)),['blobs/'+old+'.step']:new Uint8Array(oldSize)})),
    /isn’t a supported Caribou section/);
  // The right object name at the wrong size.
  await assert.rejects(openDesktop(file({'container.json':strToU8('{"format":"solidcraft-container/1"}'),
    'document.json':strToU8(JSON.stringify(base)),[path]:new Uint8Array(oldSize)})),/incomplete or damaged/);
});
