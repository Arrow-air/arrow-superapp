// Model caches (decision d-2ee9b): the list, the bridge's checks before it opens one, the fallback
// to today's open, the engine loader's file hook and the generator's verification rules.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import {zipSync,strToU8} from 'fflate';
import {pin} from '../solidcraft.mjs';
import {bridgeLine,cacheFor,cacheProblems,MAX_CACHE_BYTES} from '../model-caches.mjs';
import {staleFiles} from '../solidcraft-pin.mjs';
import {bodyDifferences,containerProblems} from '../make-caches.mjs';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const bridge=read('../../../cad-editor/bridge.html');
const list=JSON.parse(read('../model-caches.json'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const h=c=>c.repeat(64);
const entry={section:'airframe',cache:h('c'),bytes:4096,bodies:126};
const sample={solidcraft:pin.version,image:pin.web.digest,engine:h('e'),caches:{[h('a')]:entry}};

test('the list in this checkout is made for the pinned release, and bridge.html repeats it',()=>{
  assert.deepEqual(cacheProblems(list,pin),[]);
  assert.equal(bridge.match(/^const modelCaches=\{.*\};$/gm)?.length,1);
  assert(bridge.includes(bridgeLine(list)+'\n'));
  for(const [source,{section,cache}] of Object.entries(list.caches)){
    assert.equal(cacheFor(list,section,source)?.cache,cache);
    assert.equal(cacheFor(list,section==='airframe'?'power':'airframe',source),undefined);
  }
});
test('a list for another release, a wrong hash, size or section, or a reused cache is refused',()=>{
  assert.deepEqual(cacheProblems(sample,pin),[]);
  assert.deepEqual(cacheProblems({...sample,engine:'',caches:{}},pin),[]);
  const bad=[
    {...sample,solidcraft:'0.69.1'},{...sample,image:'sha256:'+h('0')},{...sample,engine:''},{...sample,engine:'E'.repeat(64)},
    {...sample,caches:{['A'.repeat(64)]:entry}},{...sample,caches:{[h('a')]:{...entry,section:'frame'}}},
    {...sample,caches:{[h('a')]:{...entry,cache:h('a')}}},{...sample,caches:{[h('a')]:{...entry,bytes:MAX_CACHE_BYTES+1}}},
    {...sample,caches:{[h('a')]:{...entry,bodies:0}}},{...sample,caches:{[h('a')]:{...entry,url:'https://x'}}},
    {...sample,caches:{[h('a')]:entry,[h('b')]:{...entry,section:'power'}}},{...sample,extra:1},
  ];
  for(const value of bad)assert.notDeepEqual(cacheProblems(value,pin),[],JSON.stringify(value).slice(0,120));
});
test('solidcraft-pin.mjs --check fails when the list or the bridge line is stale',()=>{
  const files={'cad-editor/bridge.html':bridge,'scripts/cad/stage/Editor.Dockerfile':read('../stage/Editor.Dockerfile'),
    'scripts/cad/model-caches.json':JSON.stringify(list)};
  const reader=file=>files[file];
  assert.deepEqual(staleFiles(pin,reader),[]);
  assert(staleFiles(pin,reader,sample).some(s=>s.file==='cad-editor/bridge.html'));
  assert(staleFiles(pin,reader,{...sample,solidcraft:'0.67.1'}).some(s=>s.file==='scripts/cad/model-caches.json'));
});

// The bridge's own functions, with a list of one airframe cache and fakes for the network.
function bridgeWith(caches,{wasm=h('e'),object}={}){
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'))
    .replace(/^const modelCaches=\{.*\};$/m,'const modelCaches='+JSON.stringify(caches)+';');
  const urls=[];
  const fetch=async(url,options)=>{
    urls.push(url);
    if(url==='/build.json')return {ok:true,json:async()=>({files:[{file:'x.js',sha256:h('1')},{file:'solidcraft-web-1_bg.wasm',sha256:wasm}]})};
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    const bytes=object??new Uint8Array(0);
    return {ok:true,headers:{get:()=>String(bytes.byteLength)},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  };
  const scope=runInNewContext(code+';({cacheEntry,cachedFile,runningEngine})',{crypto:webcrypto,fetch,AbortSignal,Blob,TextEncoder,TextDecoder,setTimeout});
  return {...scope,urls};
}
test('the bridge opens a cache only from the store, with its size and SHA-256, for its own engine',async()=>{
  const bytes=new Uint8Array(4096).fill(7);
  const good={engine:h('e'),caches:{[h('a')]:{section:'airframe',cache:sha(bytes),bytes:4096,bodies:126}}};
  let b=bridgeWith(good,{object:bytes});
  const it=b.cacheEntry('airframe',h('a'));
  assert.equal((await b.cachedFile(it)).size,4096);
  assert.deepEqual(b.urls,['/build.json','https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/'+sha(bytes)]);
  assert.equal(b.cacheEntry('power',h('a')),undefined);
  assert.equal(b.cacheEntry('airframe','__proto__'),undefined);
  assert.equal(b.cacheEntry('airframe',{}),undefined);
  // Another build: refused before anything is downloaded.
  b=bridgeWith(good,{object:bytes,wasm:h('f')});
  await assert.rejects(b.cachedFile(it),/No model cache/);
  assert.deepEqual(b.urls,['/build.json']);
  // Changed or short bytes in the store.
  b=bridgeWith(good,{object:new Uint8Array(4096).fill(8)});
  await assert.rejects(b.cachedFile(b.cacheEntry('airframe',h('a'))),/Wrong model cache/);
  b=bridgeWith(good,{object:new Uint8Array(100)});
  await assert.rejects(b.cachedFile(b.cacheEntry('airframe',h('a'))),/unavailable/);
  // An empty list never opens anything.
  b=bridgeWith({engine:'',caches:{}});
  await assert.rejects(b.cachedFile(undefined),/No model cache/);
});

// The bridge's first load: which file the editor frame opens for an airframe.
function firstLoad(caches,release){
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'))
    .replace(/^const modelCaches=\{.*\};$/m,'const modelCaches='+JSON.stringify(caches)+';');
  const load=bridge.slice(bridge.indexOf('  let cached=!part'),bridge.indexOf('  frame.src = '));
  const window={};
  const fetches=[];
  const fetch=async url=>{fetches.push(url);if(url==='/build.json')throw Error('offline');return {ok:true,blob:async()=>new Blob(['plain'])};};
  const out=runInNewContext(code+';const part=null,packaged=false,draft="";'+load+';({url,cached,from:()=>airframeFrom})',
    {crypto:webcrypto,fetch,AbortSignal,Blob,TextEncoder,TextDecoder,window,release});
  return {...out,window,fetches};
}
test('the airframe opens from its cache when listed, else from the plain file, and a failed cache falls back in the same load',async()=>{
  const release='170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5';
  let r=firstLoad({engine:'',caches:{}},release);
  assert.equal(r.url,'/airframe/'+release+'/Caribou-PT15-Airframe.sc');
  assert.equal(r.window.takeArrowFile,undefined);
  assert.equal(r.from(),'import');
  r=firstLoad({engine:h('e'),caches:{[release]:{section:'airframe',cache:h('c'),bytes:4096,bodies:126}}},release);
  assert.equal(r.url,'/Caribou-PT15-Airframe.sc');
  // No build info here, so no cache: the plain airframe this editor serves, verified by it.
  const file=await r.window.takeArrowFile();
  assert.equal(await file.text(),'plain');
  assert.deepEqual(r.fetches,['/build.json','/airframe/'+release+'/Caribou-PT15-Airframe.sc']);
  assert.equal(r.from(),'import');
  assert.equal(r.window.takeArrowFile,undefined);
  // Not an airframe this editor knows: nothing at all.
  r=firstLoad({engine:h('e'),caches:{[h('9')]:{section:'airframe',cache:h('c'),bytes:4096,bodies:126}}},h('9'));
  assert.equal(r.url,'');
});

// The 'native' request, run with a fake editor frame and SolidCraft.
async function native(args,{caches,bodies=20,object,wasm=h('e')}){
  const start=bridge.indexOf("          case 'native': {");
  const body=bridge.slice(start,bridge.indexOf("          case 'viewAssembly':",start));
  const code=bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'))
    .replace(/^const modelCaches=\{.*\};$/m,'const modelCaches='+JSON.stringify(caches)+';');
  const opened=[];
  const solidcraft=()=>({
    execute:async cmd=>cmd==='document.list'?{documents:[{name:'Caribou-PT15-sensors',active:true,document_id:'d'}]}:{auto_project:false},
    inspect:async()=>({bodies:Array(bodies).fill('b'),timeline:[{name:'05_Sensors'}]}),
    request:async()=>({document_id:'d',revision:1}),
  });
  const frame={contentWindow:{},set src(url){opened.push(url);this.contentWindow={solidcraft:solidcraft()};}};
  const window={};
  const fetch=async(url)=>{
    if(url==='/build.json')return {ok:true,json:async()=>({files:[{file:'a_bg.wasm',sha256:wasm}]})};
    const bytes=object;
    return {ok:true,headers:{get:()=>String(bytes.byteLength)},arrayBuffer:async()=>bytes.buffer};
  };
  const run=runInNewContext(code+`;(async(method,args)=>{let app={},result;switch(method){${body}}return result;})`,
    {crypto:webcrypto,fetch,AbortSignal,Blob,TextEncoder,TextDecoder,window,frame,setTimeout:(f)=>setTimeout(f,1),
      context:undefined,sectionList:x=>x,inView:x=>x,aircraftViews:new Map(),projectionOff:async()=>true});
  try { return {result:await run('native',args),opened,window}; }
  catch(e){ e.opened=opened; throw e; }
}
test('a native section opens from its cache, or says "No model cache." before anything changes',async()=>{
  const bytes=new Uint8Array(4096).fill(3);
  const caches={engine:h('e'),caches:{[h('5')]:{section:'sensors',cache:sha(bytes),bytes:4096,bodies:20}}};
  const r=await native({section:'sensors',cached:h('5')},{caches,object:bytes});
  assert.equal(r.result.from,'cache');assert.equal(r.result.location,'section');
  assert.deepEqual(r.opened,['/?webgl&open=/Caribou-PT15-sensors.sc']);
  // Each of these leaves the frame alone, so the app sends the file instead.
  const refusals=[
    [{section:'sensors',cached:h('6')},{caches,object:bytes}],
    [{section:'power',cached:h('5')},{caches,object:bytes}],
    [{section:'sensors',cached:h('5')},{caches,object:bytes,wasm:h('f')}],
    [{section:'sensors',cached:h('5')},{caches,object:new Uint8Array(4096)}],
  ];
  for(const [args,options] of refusals){
    const error=await native(args,options).then(()=>null,e=>e);
    assert.match(error?.message,/No model cache/);
    assert.deepEqual(error.opened,[],'the frame was left alone');
  }
  // Opened, but not as made (another body count): the app falls back too.
  await assert.rejects(native({section:'sensors',cached:h('5')},{caches,object:bytes,bodies:19}),/No model cache/);
  // Today's request, with a file, is unchanged.
  const plain=await native({section:'sensors',file:new Blob([new Uint8Array(200)])},{caches,object:bytes});
  assert.equal(plain.result.from,undefined);
});

test('the engine loader asks the bridge for the file only when SolidCraft fetches it, and takes the airframe',()=>{
  const transfer=read('../stage/transfer.mjs');
  assert.match(transfer,/Caribou-PT15-\(\[a-z\]\+\|Work\|Airframe\)/);
  assert.match(transfer,/return Promise\.resolve\(take\(\)\)\.then\(file=>/);
  assert(!transfer.includes('const file=window.parent.takeArrowFile();'));
});

// The generator's verification gate (make-caches.mjs).
const body={name:'A',closed:true,visible:true,faces:6,edges:12,vertices:8,measured_by:'smlib',face_types:{plane:6},
  kernel:{faces:6},notes:[],volume_mm3:1000,area_mm2:600,center_of_mass:[5,5,5],bbox:{min:[0,0,0],max:[10,10,10]}};
test('a cache must measure like the import path, within the upgrade gate\'s tolerances',()=>{
  assert.deepEqual(bodyDifferences([body],[structuredClone(body)]),[]);
  // Phase 1 saw the last bits of bounds differ (8e-12): within tolerance.
  assert.deepEqual(bodyDifferences([body],[{...body,bbox:{min:[0,8e-12,0],max:[10,10,10]}}]),[]);
  const changed=[{...body,name:'B'},{...body,faces:7},{...body,closed:false},{...body,face_types:{plane:5,cylinder:1}},
    {...body,volume_mm3:1000.01},{...body,area_mm2:600.001},{...body,center_of_mass:[5,5,5.001]},{...body,bbox:{min:[0,0,0],max:[10,10,10.0001]}}];
  for(const b of changed)assert.notDeepEqual(bodyDifferences([body],[b]),[],JSON.stringify(b).slice(0,80));
  assert.notDeepEqual(bodyDifferences([body],[body,body]),[]);
  assert.notDeepEqual(bodyDifferences([],[]),[]);
});
test('a cached file holds exactly the plain design and blobs plus SolidCraft\'s cache',()=>{
  const doc={name:'Caribou PT1.5 Airframe',format:'solidcraft/92',features:[{type:'import'}]};
  const step=strToU8('ISO-10303-21;');
  const plain=zipSync({'document.json':strToU8(JSON.stringify(doc)),'container.json':strToU8('{}'),['blobs/'+sha(step)+'.step']:step});
  const cached=(changes={},extra={})=>{
    const d=strToU8(JSON.stringify({...doc,name:'Caribou-PT15-Airframe',format:'solidcraft/'+pin.format,...changes}));
    const bin=strToU8('bodies');
    return zipSync({'document.json':d,'container.json':strToU8('{}'),['blobs/'+sha(step)+'.step']:step,'cache/bodies.bin':bin,
      'cache/model.json':strToU8(JSON.stringify({format:'solidcraft-model-cache/10',evaluation:'x/wasm32-unknown',document:sha(d),payload:sha(bin)})),...extra});
  };
  assert.deepEqual(containerProblems(plain,cached(),pin.format),[]);
  // SolidCraft's own thumbnail, and its maps in another key order, are fine.
  assert.deepEqual(containerProblems(plain,cached({},{'cache/thumbnail.png':step}),pin.format),[]);
  const maps=zipSync({'document.json':strToU8(JSON.stringify({...doc,body_offsets:{a:1,b:2}})),'container.json':strToU8('{}'),['blobs/'+sha(step)+'.step']:step});
  const swapped=JSON.stringify({...doc,body_offsets:{b:2,a:1},name:'x',format:'solidcraft/'+pin.format});
  const bin=strToU8('bodies');
  const make=text=>zipSync({'document.json':strToU8(text),'container.json':strToU8('{}'),['blobs/'+sha(step)+'.step']:step,'cache/bodies.bin':bin,
    'cache/model.json':strToU8(JSON.stringify({format:'solidcraft-model-cache/10',evaluation:'x/wasm32-unknown',document:sha(strToU8(text)),payload:sha(bin)}))});
  assert.deepEqual(containerProblems(maps,make(swapped),pin.format),[]);
  assert.notDeepEqual(containerProblems(maps,make(swapped.replace('"b":2','"b":3')),pin.format),[]);
  assert.notDeepEqual(containerProblems(plain,cached({features:[]}),pin.format),[]);
  assert.notDeepEqual(containerProblems(plain,cached({},{'blobs/other.step':step}),pin.format),[]);
  assert.notDeepEqual(containerProblems(plain,cached({},{'cache/../x.json':step}),pin.format),[]);
  assert.notDeepEqual(containerProblems(plain,cached({},{'scripts/x.js':step}),pin.format),[]);
  assert.notDeepEqual(containerProblems(plain,zipSync({'document.json':strToU8(JSON.stringify(doc)),['blobs/'+sha(step)+'.step']:step}),pin.format),[]);
});
