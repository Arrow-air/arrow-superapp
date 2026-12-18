// Offline, fresh profile. Tiny world-space triangles exercise the real renderer;
// stub the two cross-origin bridge protocols, never load a CAD engine or use an account.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const realBridge=readFileSync(__dirname+'/../cad-editor/bridge.html','utf8');
const stepNote='The ⚠ on the first timeline step is SolidCraft noting tolerances in the original STEP export. '+
  "It doesn't change the model.";
// Polls a condition in this process (route handlers run here, not in the page).
async function until(ok){
  for(let i=0;i<200 && !ok();i++)await new Promise(r=>setTimeout(r,25));
  assert(ok());
}
// Whether a frame may use WebHID (SolidCraft's pen detection) and the Gamepad API (its 3D mouse).
const inputs=f=>f.evaluate(async()=>[
  await navigator.hid.getDevices().then(()=>'hid',e=>e.name),
  (()=>{try{navigator.getGamepads();return 'gamepad';}catch(e){return e.name;}})(),
]);
const hashes={
  frame:'0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00',
  'mounts-and-guides':'d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1'
};
const names=Object.keys(hashes), base='a'.repeat(40), newer='b'.repeat(40);
function documentFor(name) {
  return JSON.stringify({format:'solidcraft/92',name,params:[],features:[
    {id:1,type:'import',step:'',step_blob:'blobs/'+hashes[name]+'.step'}]});
}
function stub(mesh){
  const channel=new MessageChannel(),port=channel.port1;
  let source;
  const revision=()=>({document_id:window.parentView?'parent':'fixture',revision:window.changed?2:1,
    location:window.parentView?'assembly':'section'});
  const bodies=()=>{
    const x=source.name==='frame'?-4:2;
    return [{name:source.name+' part',visible:true,tolerance:0.05,
      positions:new Float32Array([x,0,0,x+2,0,0,x,window.changed?3:2,0]),index:new Uint16Array([0,1,2])}];
  };
  port.onmessage=({data:{id,method,args,text,request}})=>{
    if(mesh){
      if(method==='load'){source=JSON.parse(text);port.postMessage({count:1});}
      if(method==='mesh')port.postMessage({request,count:1,meshes:bodies()});
      return;
    }
    let result={};
    if(method==='viewAssembly'){
      window.parentView=true;
      window.sections=args.items.map(i=>[i.key,JSON.parse(i.text).name]);
      source=JSON.parse(args.items[0].text);result=revision();
    }
    if(method==='import'||method==='assembly'){
      source=JSON.parse(args.text);window.opened=source.name;
      if(method==='assembly'){window.peer=JSON.parse(args.peer).name;result=revision();}
    }
    if(method==='resume'){window.parentView=false;result=revision();}
    if(method==='revision')result=revision();
    if(method==='inspect')result={params:[],bodies:bodies(),timeline:[1]};
    if(method==='display')result={count:1,bodies:bodies()};
    if(method==='export')result={...revision(),dirty:false,changed:!!window.changed,text:JSON.stringify({...source,
      features:[...source.features,{id:2,name:'Test',type:'scale'}]})};
    port.postMessage({id,result});
  };
  parent.postMessage(mesh?'arrow.package.v1':'arrow.cad.v1','*',[channel.port2]);
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const web=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>web.once('listening',ok));
  const site='http://127.0.0.1:'+web.address().port;
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1340,height:860}});
    p.setDefaultTimeout(11000);
    const errors=[],reads=[],bridges=[];
    let sha=base, bad=true, offline=false, real=false, releaseFrame;
    const frameHeld=new Promise(r=>releaseFrame=r);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site && u.pathname.startsWith('/api/cad/github/')){
        const a=u.pathname.split('/').pop(),q=req.postDataJSON();
        if(a==='session')return r.fulfill({json:{configured:false,login:null}});
        if(a==='list')return r.fulfill({json:{repo:'Arrow-air/project-caribou',base_sha:sha,pulls:[],
          designs:names.map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
        if(a==='read'){
          reads.push([q.name,q.sha]);
          // The first frame read waits until the test has seen the loading order.
          if(q.name==='frame')await frameHeld;
          if(offline && q.name===names[0])return r.fulfill({status:503,json:{error:'Reference unavailable'}});
          return r.fulfill({json:{sha:bad&&q.name==='frame'?newer:q.sha,document:documentFor(bad?'frame':q.name)}});
        }
        errors.push(a);return r.abort();
      }
      if(u.origin===site)return r.continue();
      if(u.hostname==='cad-editor.arrowair.com' && u.pathname==='/bridge.html' && real)
        return r.fulfill({contentType:'text/html',body:realBridge});
      // SolidCraft's own page inside the real bridge: an empty stand-in.
      if(u.hostname==='cad-editor.arrowair.com' && u.pathname==='/' && u.searchParams.get('embed')==='editor')
        return r.fulfill({contentType:'text/html',body:'<!doctype html><title>SolidCraft</title>'});
      if(u.hostname==='cad-editor.arrowair.com' && u.pathname==='/bridge.html'){
        const mesh=u.searchParams.get('mesh')==='inline';
        bridges.push(mesh?'reader':'editor');
        return r.fulfill({contentType:'text/html',body:'<script>('+stub.toString()+')('+mesh+')</script>'});
      }
      if(u.pathname.includes('sa-cad-pt15-public-v1'))errors.push('unverified preview fetched');
      return r.abort();
    });
    await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
    const card=p.getByLabel('Caribou assembly',{exact:true}), layers=card.locator('.layer');
    // Frame first: both sources are read at once, the other section waits for the
    // frame, and the view says what is loading. No picture for an unknown revision.
    await card.locator('.overlay').filter({hasText:/^Loading frame…$/}).waitFor();
    await until(()=>reads.length===2);
    assert.deepEqual(reads.map(([n])=>n).sort(),[...names].sort());
    await layers.nth(1).getByText('Waiting for the frame',{exact:true}).waitFor();
    assert.equal(await card.locator('.poster').count(),0);
    releaseFrame();
    await card.getByText('Preview unavailable',{exact:false}).last().waitFor();
    await button(card,'Retry').nth(1).waitFor();
    assert.equal(await card.getByText(/Preview unavailable/).count(),2);
    assert.deepEqual(bridges,[]);
    // 3D mice and pens: the real bridge passes hid and gamepad on to SolidCraft's frame.
    // The practice plate imports no STEP file, so it has no tolerance note.
    real=true;
    await button(p,'Practice on a sample plate →').click();
    const practice=p.getByRole('dialog',{name:'SolidCraft workspace'});
    await practice.waitFor();
    assert.equal(await practice.locator('iframe').getAttribute('allow'),'hid; gamepad');
    await until(()=>p.frames().some(f=>f.url().includes('embed=editor')));
    for(const f of p.frames().filter(f=>f.url().includes('cad-editor.arrowair.com')))
      assert.deepEqual(await inputs(f),['hid','gamepad'],f.url());
    const bridge=p.frames().find(f=>f.url().includes('/bridge.html?sample'));
    assert.equal(await bridge.evaluate(()=>document.querySelector('iframe').getAttribute('allow')),'fullscreen; hid; gamepad');
    assert.equal(await practice.getByText(stepNote).count(),0);
    // Closing returns focus to Practice, which loads the next editor ahead of a click: the stub from here.
    real=false;
    await button(practice,'Close').click();await practice.waitFor({state:'hidden'});
    bad=false;
    for(let i=0;i<2;i++){
      const l=layers.nth(i);
      await button(l,'Retry').click();await l.getByText(/No verified preview/).waitFor();
      await button(l,'Build preview').click();await l.locator('summary').waitFor();
    }
    const count=(x,n)=>x.locator('.count').filter({hasText:new RegExp('^'+n+' bod(y|ies)$')}).waitFor();
    await count(card,2);
    assert.equal(await card.locator('canvas').count(),1);
    assert.equal(await button(p,'View 3D').count(),0);
    const open=button(card,'Open in SolidCraft'),dlg=p.getByRole('dialog',{name:'SolidCraft workspace'});
    assert(await open.isEnabled());
    assert.equal(await button(card,'Edit a copy').count(),0);
    const v=await card.locator('canvas').boundingBox();
    assert.ok(v.height>=175 && v.height<=300);
    await p.setViewportSize({width:390,height:844});
    await count(card,2);
    assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert(await open.isVisible());
    // One editor loaded ahead of a click (focus back on Practice), then the two previews.
    assert.deepEqual(bridges,['editor','reader','reader']);
    await open.click();await dlg.getByText(/1 body ·/).waitFor();
    await dlg.getByText(stepNote,{exact:true}).waitFor();
    const viewer=p.frames().find(f=>f.url().includes('/bridge.html'));
    assert.deepEqual(await viewer.evaluate(()=>window.sections),names.map(k=>[k,k]));
    assert.deepEqual(await inputs(viewer),['hid','gamepad']);
    assert.equal(await button(dlg,'Review draft').count(),0);
    assert.equal(await button(dlg,'Edit a copy').count(),0);
    assert.equal(await button(dlg,'Download .sc').count(),0);
    await button(dlg,'Close').click();await dlg.waitFor({state:'hidden'});
    await p.setViewportSize({width:1340,height:860});
    await button(card,'Hide Frame').click();await count(card,1);
    await open.click();await dlg.getByText(/1 body ·/).waitFor();
    const both=p.frames().find(f=>f.url().includes('/bridge.html'));
    assert.deepEqual(await both.evaluate(()=>window.sections),names.map(k=>[k,k]));
    await button(dlg,'Close').click();await count(card,1);
    await button(card,'Show all').click();await count(card,2);
    await layers.first().locator('summary').click();
    await button(card,'frame part').click();
    await button(card,'Isolate').click();await count(card,1);
    await layers.nth(1).locator('.select').click();await count(card,1);
    // This stub bridge has no reset: every session gets a fresh editor, as before.
    assert.deepEqual(bridges,['editor','reader','reader','editor','editor']);
    assert.equal(reads.length,4);assert(reads.every(([n,s])=>names.includes(n)&&s===base));
    await button(card,'Edit a copy').click();
    await dlg.getByText(/1 body ·/).waitFor();
    await dlg.getByText(stepNote,{exact:true}).waitFor();
    assert.equal(await dlg.getByLabel('Assembly reference',{exact:true}).count(),0);
    assert.equal(await dlg.locator('iframe').count(),1);
    const f=p.frames().find(f=>f.url().includes('/bridge.html'));
    assert.deepEqual(await f.evaluate(()=>[window.opened,window.peer]),[names[1],names[0]]);
    await dlg.getByLabel('Commit message').fill('Edit mounts');
    await f.evaluate(()=>{window.changed=true;window.parentView=true});
    const back=button(dlg,'Return to Mounts and guides');
    await back.waitFor();
    assert(await button(dlg,'Review draft').isDisabled());
    assert(await button(dlg,'Download .sc').isDisabled());
    await back.click();
    await dlg.getByText(/1 body ·/).waitFor();
    await button(dlg,'Review draft').click();
    await button(p,'Keep editing').waitFor();
    // Signed out, the draft is kept in this browser, one per section (project/section).
    const draft=await p.evaluate(()=>new Promise(ok=>{
      const op=indexedDB.open('arrow-cad-github',1);
      op.onsuccess=()=>{const q=op.result.transaction('drafts').objectStore('drafts').get('caribou/mounts-and-guides');
        q.onsuccess=()=>ok(q.result);};
    }));
    assert.equal(draft.name,names[1]);assert.equal(draft.before,documentFor(names[1]));
    assert.equal(draft.base_sha,base);assert.equal(JSON.parse(draft.document).features.length,2);
    assert(!draft.document.includes(hashes.frame));assert(draft.document.includes(hashes[names[1]]));
    assert.deepEqual(bridges,['editor','reader','reader','editor','editor','editor']);
    // The other section must be read at the DRAFT base even when main has moved.
    sha=newer;reads.length=0;
    // Make storage lose the race with the catalogue. No main assembly may
    // mount while the page is deciding whether to reopen the old draft.
    await p.addInitScript(()=>{
      if(window!==top)return;
      const open=indexedDB.open.bind(indexedDB);
      indexedDB.open=(name,...args)=>{
        const request=open(name,...args);
        if(name==='arrow-cad-github'){
          const success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess');
          Object.defineProperty(request,'onsuccess',{set(handler){
            success.set.call(request,e=>setTimeout(()=>handler.call(request,e),350));
          }});
        }
        return request;
      };
    });
    await p.reload({waitUntil:'domcontentloaded'});
    await p.getByText(/Main moved to/).first().waitFor();
    await button(p,'Keep editing').click();await dlg.getByText(/1 body ·/).waitFor();
    assert.deepEqual(reads.filter(([n])=>n==='frame'),[['frame',base]]);
    // A peer outage must not prevent recovering the selected draft.
    offline=true;
    p.on('dialog',d=>d.accept());
    await p.reload({waitUntil:'domcontentloaded'});
    await button(p,'Keep editing').click();
    await button(dlg,'Open section only').click();
    await dlg.getByText(/1 body ·/).waitFor();
    const solo=p.frames().find(f=>f.url().includes('/bridge.html'));
    assert.equal(await solo.evaluate(()=>window.opened),names[1]);
    assert.equal(await solo.evaluate(()=>window.peer),undefined);
    assert.deepEqual(errors,[]);
    console.log('PASS inline assembly: frame first, no extra viewer, wrong revisions, manual build, Finish Edit, isolated save, '+
      'pinned draft reference, STEP note, hid and gamepad delegated');
  }finally{await browser.close();web.closeAllConnections();web.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
