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

// The bridge's own code, with a given list and fakes for the network. `store(url, signal)` answers the
// public store: a Response-like object, a thrown error, or a promise that settles only on abort.
const response=(bytes,{status=200,length=bytes.byteLength,extra=0}={})=>({
  ok:status>=200&&status<300,status,headers:{get:k=>/content-length/i.test(k)?String(length):null},
  body:{getReader(){let sent=false;return {read:async()=>sent?{done:true}:(sent=true,{done:false,value:extra?new Uint8Array(bytes.byteLength+extra):bytes})};}},
  blob:async()=>new Blob([bytes]),json:async()=>JSON.parse(new TextDecoder().decode(bytes)),
});
const hang=(_,signal)=>new Promise((_,fail)=>signal?.addEventListener('abort',()=>fail(Error('aborted'))));
function bridgeCode(caches,budget=90000){
  return bridge.slice(bridge.indexOf('const objects ='),bridge.indexOf('let port;'))
    .replace(/^const modelCaches=\{.*\};$/m,'const modelCaches='+JSON.stringify(caches)+';')
    .replace('const CACHE_BUDGET_MS=90000;','const CACHE_BUDGET_MS='+budget+';');
}
function fakeFetch({wasm=h('e'),store,plain=new Uint8Array([1,2,3])}){
  const urls=[];
  const fetch=async(url,options={})=>{
    urls.push(url);
    if(url==='/build.json')return response(new TextEncoder().encode(JSON.stringify({files:[{file:'x.js',sha256:h('1')},{file:'solidcraft-web-1_bg.wasm',sha256:wasm}]})));
    if(url.startsWith('/airframe/'))return response(plain);
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    return store(url,options.signal);
  };
  return {fetch,urls};
}
const sandbox=extra=>({crypto:webcrypto,AbortSignal,AbortController,Blob,TextEncoder,TextDecoder,setTimeout,clearTimeout,performance,...extra});
function bridgeWith(caches,{wasm=h('e'),object,store,budget}={}){
  const net=fakeFetch({wasm,store:store??(()=>response(object??new Uint8Array(0)))});
  const scope=runInNewContext(bridgeCode(caches,budget)+';({cacheEntry,cachedFile,runningEngine})',sandbox({fetch:net.fetch}));
  return {...scope,urls:net.urls};
}
test('the bridge opens a cache only from the store, with its size and SHA-256, for its own engine',async()=>{
  const bytes=new Uint8Array(4096).fill(7);
  const good={engine:h('e'),caches:{[h('a')]:{section:'airframe',cache:sha(bytes),bytes:4096,bodies:126}}};
  let b=bridgeWith(good,{object:bytes});
  const it=b.cacheEntry('airframe',h('a'));
  assert.equal((await b.cachedFile(it)).size,4096);
  assert.deepEqual(b.urls,['/build.json','https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/'+sha(bytes)]);
  // The engine is read again for each open (a page can outlive a deploy).
  await b.cachedFile(it);
  assert.equal(b.urls.filter(u=>u==='/build.json').length,2);
  assert.equal(b.cacheEntry('power',h('a')),undefined);
  assert.equal(b.cacheEntry('airframe','__proto__'),undefined);
  assert.equal(b.cacheEntry('airframe',{}),undefined);
  // Another build: refused before anything is downloaded.
  b=bridgeWith(good,{object:bytes,wasm:h('f')});
  await assert.rejects(b.cachedFile(it),/No model cache/);
  assert.deepEqual(b.urls,['/build.json']);
  // An empty list never opens anything.
  b=bridgeWith({engine:'',caches:{}});
  await assert.rejects(b.cachedFile(undefined),/No model cache/);
});

// What the store can do in production's first state (no object yet: it answers 400), and every other way
// a cache can fail. Each must leave the airframe to its plain file, in the same load.
const failures=bytes=>[
  ['the store answers 400 (no such object)',()=>response(new Uint8Array(0),{status:400})],
  ['the store answers 404',()=>response(new Uint8Array(0),{status:404})],
  ['the fetch fails',()=>{throw TypeError('Failed to fetch');}],
  ['the store never answers (timeout)',hang],
  ['a wrong length is announced',()=>response(bytes,{length:bytes.byteLength-1})],
  ['more bytes than announced',()=>response(bytes,{extra:10})],
  ['the bytes are changed',()=>response(new Uint8Array(bytes.byteLength).fill(9))],
];

// The bridge's first load, run as the page runs it for ?airframe=<hash>: which file the editor frame
// opens, and what SolidCraft gets when it fetches it.
function load(caches,release,options={}){
  const block=bridge.slice(bridge.indexOf('  const params = new URLSearchParams(location.search);'),bridge.indexOf('  // Until SolidCraft runs'));
  const window={}, frame={};
  const net=fakeFetch(options);
  const run=runInNewContext(bridgeCode(caches,options.budget)+';'+block+';({from:()=>airframeFrom,arrived:()=>airframeArrived})',
    sandbox({fetch:net.fetch,window,frame,isSecureContext:true,location:{search:'?airframe='+release},encodeURIComponent,URLSearchParams}));
  return {...run,window,frame,urls:net.urls};
}
const release='170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5';
test('?airframe= opens the plain airframe when nothing is listed, exactly as before',()=>{
  const r=load({engine:'',caches:{}},release);
  assert.equal(r.frame.src,'/?embed=editor&open='+encodeURIComponent('/airframe/'+release+'/Caribou-PT15-Airframe.sc'));
  assert.equal(r.window.takeArrowFile,undefined);
  assert.equal(r.arrived(),undefined);
  assert.equal(r.from(),'import');
  // Not an airframe this editor knows: no file at all.
  assert.equal(load({engine:h('e'),caches:{[h('9')]:{section:'airframe',cache:h('c'),bytes:4096,bodies:126}}},h('9')).frame.src,'/?embed=editor');
});
test('?airframe= with a listed cache: the cache when it checks out, else the plain file in the same load',async()=>{
  const bytes=new Uint8Array(4096).fill(5);
  const caches={engine:h('e'),caches:{[release]:{section:'airframe',cache:sha(bytes),bytes:4096,bodies:126}}};
  let r=load(caches,release,{store:()=>response(bytes)});
  assert.equal(r.frame.src,'/?embed=editor&open='+encodeURIComponent('/Caribou-PT15-Airframe.sc'));
  const file=await r.window.takeArrowFile();
  assert.equal(file.size,4096);assert.equal(r.from(),'cache');
  await r.arrived();
  assert.equal(r.window.takeArrowFile,undefined,'taken once');
  for(const [what,store] of failures(bytes)){
    r=load(caches,release,{store,budget:300});
    const plain=await r.window.takeArrowFile();
    assert.deepEqual([...new Uint8Array(await plain.arrayBuffer())],[1,2,3],what);
    assert.equal(r.from(),'import',what);
    assert.equal(r.urls.at(-1),'/airframe/'+release+'/Caribou-PT15-Airframe.sc',what);
    await r.arrived();
  }
  // Another build: the plain file, and the store is never asked.
  r=load(caches,release,{wasm:h('f'),store:()=>assert.fail('the store was asked')});
  assert.equal((await r.window.takeArrowFile()).size,3);
  assert.equal(r.from(),'import');
});
test('a slow cache gives way to the plain file early, not at the end of its budget',async()=>{
  const bytes=new Uint8Array(4096).fill(5);
  const caches={engine:h('e'),caches:{[release]:{section:'airframe',cache:sha(bytes),bytes:4096,bodies:126}}};
  // The first 64 bytes arrive at once, then nothing more until aborted.
  const slow=(_,signal)=>({ok:true,status:200,headers:{get:()=>'4096'},body:{getReader(){let n=0;return {read:()=>n++?
    new Promise((_,fail)=>signal.addEventListener('abort',()=>fail(Error('aborted')))):Promise.resolve({done:false,value:bytes.subarray(0,64)})};}}});
  const r=load(caches,release,{store:slow,budget:1500});
  const started=Date.now();
  assert.equal((await r.window.takeArrowFile()).size,3);
  assert.ok(Date.now()-started<2200,'gave up within its budget');
  assert.equal(r.from(),'import');
});
test('the airframe\'s 45 s wait starts once SolidCraft has the file, not when the host asks',async()=>{
  let inspected=0;
  const ready=runInNewContext(bridgeCode({engine:'',caches:{}})+';let arrive;airframeArrived=new Promise(r=>{arrive=r;});({readyAirframe,go:()=>arrive()})',
    {setTimeout,clearTimeout});
  const timeline=['01_Frame','06_Mounts_and_guides','07_Landing_gear'].map(name=>({name}));
  const app={inspect:async()=>{inspected++;return {bodies:Array(126),timeline};},
    execute:async c=>c==='view.fit'?{}:{documents:[{name:'Caribou-PT15-Airframe',document_id:'d',active:true}]},
    request:async()=>({document_id:'d',revision:1})};
  const done=ready.readyAirframe(app,()=>{},release);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(inspected,0,'nothing is asked before the file arrives');
  ready.go();
  const r=await done;
  assert.equal(r.location,'assembly');assert.ok(inspected>0);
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
    if(url==='/build.json')return response(new TextEncoder().encode(JSON.stringify({files:[{file:'a_bg.wasm',sha256:wasm}]})));
    return response(object);
  };
  const run=runInNewContext(code+`;(async(method,args)=>{let app={},result;switch(method){${body}}return result;})`,
    {crypto:webcrypto,fetch,AbortSignal,AbortController,Blob,TextEncoder,TextDecoder,window,frame,setTimeout:(f,ms)=>setTimeout(f,ms>=1000?ms:1),clearTimeout,performance,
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

test('the app asks for a native section\'s cache only when listed, and sends today\'s file on any refusal',async()=>{
  const {openNative}=await import('../../../src/modules/cad/modelCaches.ts');
  const text='{"name":"05_Sensors"}';
  const source=sha(new TextEncoder().encode(text));
  const listed={solidcraft:pin.version,image:pin.web.digest,engine:h('e'),caches:{[source]:{section:'sensors',cache:h('c'),bytes:4096,bodies:20}}};
  const calls=[];
  const file=new Blob(['plain']);
  const request=refuse=>async(method,args)=>{calls.push(args);if(args.cached&&refuse)throw Error(refuse);return {location:'section',from:args.cached?'cache':undefined};};
  // Listed: the cache first, then (refused, or an older bridge's error) today's file.
  for(const refusal of ['No model cache.','Invalid aircraft file.']){
    calls.length=0;
    const r=await openNative(request(refusal),'sensors',text,async()=>file,undefined,listed);
    assert.deepEqual(calls.map(c=>Object.keys(c).sort().join()),['cached,section','file,section']);
    assert.equal(calls[1].file,file);assert.equal(r.from,undefined);
  }
  calls.length=0;
  assert.equal((await openNative(request(''),'sensors',text,async()=>assert.fail('no file needed'),undefined,listed)).from,'cache');
  // Not listed (another text, another section, or this checkout's list): straight to today's file.
  for(const [section,body,list] of [['sensors','{"other":1}',listed],['power',text,listed],['sensors',text,undefined]]){
    calls.length=0;
    await openNative(request('No model cache.'),section,body,async()=>file,undefined,list);
    assert.deepEqual(calls.map(c=>Object.keys(c).sort().join()),['file,section']);
  }
});
