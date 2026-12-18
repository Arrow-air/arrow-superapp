import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {airframeCache} from '../../../src/modules/cad/assembly.ts';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const bridge=read('../../../cad-editor/bridge.html');
const editor=read('../stage/editor.mjs');
// The 17 Dec airframe (Julius's STEP): frame, mounts and landing gear, 126 bodies (app releases.ts).
const release='170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5';
// The 16 Dec baseline's sources and caches, dropped on 18 Dec (Caribou #86).
const dec16={
  frame:'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
  'mounts-and-guides':'0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
  'landing-gear':'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
};
const pair='d31dddf584d27dd0b6f6d61eb92e98020679c3ff75799929f921598c69392f67';
const dec16Airframe='81606ebb482f8c429a0f91a6a33cca0429c46189def4071bcdfa0206973bbed8';

test('the 16 Dec airframes are gone: neither the 83-body pair nor the 173-body airframe opens',async t=>{
  for(const text of [bridge,editor])for(const hash of [pair,dec16Airframe])assert(!text.includes(hash),hash);
  t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
    Uint8Array.from(Buffer.from(dec16[new TextDecoder().decode(bytes)]||'00','hex')).buffer);
  const items=Object.keys(dec16).map(key=>({key,text:key}));
  assert.equal(await airframeCache(items),'');
  assert.equal(await airframeCache(items.filter(x=>x.key!=='landing-gear')),'');
});
test('editor only fetches the fixed asset and rejects short, corrupt or missing bytes',async()=>{
  let response;
  const code=editor.slice(editor.indexOf('const releases='),editor.indexOf('createServer((req,res)'));
  const load=runInNewContext(code+';loadAirframe',{AbortSignal,Buffer,
    fetch:async url=>{assert(url.endsWith('/sha256/'+release));return response;},
    createHash:()=>({update:()=>({digest:()=>'0'.repeat(64)})})});
  await assert.rejects(load(),/Unknown airframe/);
  await assert.rejects(load(dec16Airframe),/Unknown airframe/);
  response={ok:false};await assert.rejects(load(release),/unavailable/);
  response={ok:true,headers:{get:()=>1}};await assert.rejects(load(release),/unavailable/);
  response={ok:true,headers:{get:()=>3931567},arrayBuffer:async()=>new ArrayBuffer(3931567)};
  await assert.rejects(load(release),/Wrong airframe/);
});
test('waits for the active airframe tab, not an empty document or another revision',async()=>{
  let polls=0;
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'));
  const open=runInNewContext(code+';readyAirframe',{setTimeout:fn=>fn()});
  const timeline=['01_Frame','06_Mounts_and_guides','07_Landing_gear'].map(name=>({name}));
  const r=await open({
    inspect:async()=>({bodies:Array(++polls===1?0:126),timeline}),
    execute:async command=>command==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'ok',active:true}]},
    request:async()=>({document_id:polls===2?'other':'ok',revision:3})
  },()=>{},release);
  assert.equal(polls,3);assert.equal(r.location,'assembly');assert.equal(r.internal,true);
});

test('will not report ready on another airframe\'s tab or an incomplete timeline',async()=>{
  let polls=0;
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'));
  const open=runInNewContext(code+';readyAirframe',{setTimeout:fn=>fn()});
  const timeline=['01_Frame','06_Mounts_and_guides','07_Landing_gear'].map(name=>({name}));
  const r=await open({
    // A 173-body tab (the 16 Dec airframe), then the 17 Dec one before its landing gear import is listed.
    inspect:async()=>({bodies:Array(++polls===1?173:126),timeline:timeline.slice(0,polls===2?2:3)}),
    execute:async command=>command==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'ok',active:true}]},
    request:async()=>({document_id:'ok',revision:3})
  },()=>{},release);
  assert.equal(polls,3);assert.equal(r.internal,true);
});

test('the 17 Dec airframe (126 bodies) requires its own three exact sources, never the 16 Dec ones',async t=>{
  const pins={
    frame:'5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1',
    'mounts-and-guides':'c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd',
    'landing-gear':'43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9',
    'old-gear':dec16['landing-gear'],
  };
  const items=['frame','mounts-and-guides','landing-gear'].map(key=>({key,text:key}));
  assert(bridge.includes(release) && editor.includes(release));
  t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
    Uint8Array.from(Buffer.from(pins[new TextDecoder().decode(bytes)]||'00','hex')).buffer);
  assert.equal(await airframeCache([...items].reverse()),release);
  assert.equal(await airframeCache(items.slice(1)),'');
  assert.equal(await airframeCache([...items,items[0]]),'');
  // A 17 Dec frame with the 16 Dec landing gear is no airframe.
  assert.equal(await airframeCache(items.map(x=>x.key==='landing-gear'?{...x,text:'old-gear'}:x)),'');
  for(const item of items)
    assert.equal(await airframeCache(items.map(x=>x===item?{...x,text:'changed'}:x)),'');
});

test('the 17 Dec airframe opens with 126 bodies and its three imports',async()=>{
  let polls=0;
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'));
  const open=runInNewContext(code+';readyAirframe',{setTimeout:fn=>fn()});
  const timeline=['01_Frame','06_Mounts_and_guides','07_Landing_gear'].map(name=>({name}));
  const r=await open({
    inspect:async()=>({bodies:Array(++polls===1?173:126),timeline}),
    execute:async command=>command==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'ok',active:true}]},
    request:async()=>({document_id:'ok',revision:3})
  },()=>{},release);
  assert.equal(polls,2);assert.equal(r.internal,true);
});
