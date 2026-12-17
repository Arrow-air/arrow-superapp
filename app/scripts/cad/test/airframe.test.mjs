import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {airframeCache} from '../../../src/modules/cad/assembly.ts';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const bridge=read('../../../cad-editor/bridge.html');
const editor=read('../stage/editor.mjs');
const hash=/const airframeHash='([a-f0-9]{64})'/.exec(editor)[1];

test('editable model: source order does not matter, replacing either file invalidates the pair',async t=>{
  const items=[{key:'frame',text:'test-frame'},{key:'mounts-and-guides',text:'test-mounts'}];
  assert.equal(await airframeCache(items),'');
  const pins=['ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
    '0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3'];
  t.mock.method(crypto.subtle,'digest',async(_,bytes)=>{
    const which=items.findIndex(x=>x.text===new TextDecoder().decode(bytes));
    return Uint8Array.from(Buffer.from(pins[which]||'00','hex')).buffer;
  });
  assert(bridge.includes(hash));
  assert.equal(await airframeCache([...items].reverse()),hash);
  for(const i of [0,1]){
    assert.equal(await airframeCache([items[i]]),'');
    assert.equal(await airframeCache([items[i],items[i]]),'');
    assert.equal(await airframeCache(items.map((item,j)=>j===i?{...item,text:item.text+' '}:item)),'');
  }
});
test('editor only fetches the fixed asset and rejects short, corrupt or missing bytes',async()=>{
  let response;
  const code=editor.slice(editor.indexOf('const airframeHash='),editor.indexOf('createServer((req,res)'));
  const load=runInNewContext(code+';loadAirframe',{AbortSignal,Buffer,
    fetch:async url=>{assert(url.endsWith('/sha256/'+hash));return response;},
    createHash:()=>({update:()=>({digest:()=>'0'.repeat(64)})})});
  response={ok:false};await assert.rejects(load(),/unavailable/);
  response={ok:true,headers:{get:()=>1}};await assert.rejects(load(),/unavailable/);
  response={ok:true,headers:{get:()=>6534759},arrayBuffer:async()=>new ArrayBuffer(6534759)};
  await assert.rejects(load(),/Wrong airframe/);
});
test('waits for the active airframe tab, not an empty document or another revision',async()=>{
  let polls=0;
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'));
  const open=runInNewContext(code+';readyAirframe',{setTimeout:fn=>fn()});
  const r=await open({
    inspect:async()=>({bodies:Array(++polls===1?0:83),timeline:[{name:'01_Frame'},{name:'06_Mounts_and_guides'}]}),
    execute:async command=>command==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'ok',active:true}]},
    request:async()=>({document_id:polls===2?'other':'ok',revision:3})
  },()=>{},hash);
  assert.equal(polls,3);assert.equal(r.location,'assembly');assert.equal(r.internal,true);
});

test('the 173-body release requires all three exact sources, including landing gear',async t=>{
  const pins={
    frame:'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
    'mounts-and-guides':'0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
    'landing-gear':'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
  };
  const items=Object.keys(pins).map(key=>({key,text:key}));
  const release='81606ebb482f8c429a0f91a6a33cca0429c46189def4071bcdfa0206973bbed8';
  assert(bridge.includes(release) && editor.includes(release));
  t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
    Uint8Array.from(Buffer.from(pins[new TextDecoder().decode(bytes)]||'00','hex')).buffer);
  assert.equal(await airframeCache([...items].reverse()),release);
  assert.equal(await airframeCache(items.slice(1)),'');
  assert.equal(await airframeCache([...items,items[0]]),'');
  for(const item of items)
    assert.equal(await airframeCache(items.map(x=>x===item?{...x,text:'changed'}:x)),'');
});

test('the gear release will not report ready on the previous tab or an incomplete timeline',async()=>{
  let polls=0;
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'));
  const open=runInNewContext(code+';readyAirframe',{setTimeout:fn=>fn()});
  const timeline=['01_Frame','06_Mounts_and_guides','07_Landing_gear'].map(name=>({name}));
  const r=await open({
    inspect:async()=>({bodies:Array(++polls===1?83:173),timeline:timeline.slice(0,polls<3?2:3)}),
    execute:async command=>command==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'ok',active:true}]},
    request:async()=>({document_id:'ok',revision:3})
  },()=>{},'81606ebb482f8c429a0f91a6a33cca0429c46189def4071bcdfa0206973bbed8');
  assert.equal(polls,3);assert.equal(r.internal,true);
});

test('the 17 Dec airframe (126 bodies) requires its own three exact sources, never the 16 Dec ones',async t=>{
  const pins={
    frame:'5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1',
    'mounts-and-guides':'c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd',
    'landing-gear':'43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9',
    'old-gear':'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
  };
  const items=['frame','mounts-and-guides','landing-gear'].map(key=>({key,text:key}));
  const release='170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5';
  assert(bridge.includes(release) && editor.includes(release));
  t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
    Uint8Array.from(Buffer.from(pins[new TextDecoder().decode(bytes)]||'00','hex')).buffer);
  assert.equal(await airframeCache([...items].reverse()),release);
  // A 17 Dec frame with the 16 Dec landing gear is neither airframe.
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
  },()=>{},'170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5');
  assert.equal(polls,2);assert.equal(r.internal,true);
});
