// Offline, fresh profile. Tiny world-space triangles exercise the real renderer;
// stub the two cross-origin bridge protocols, never load a CAD engine or use an account.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
const hashes={
  frame:'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286',
  'mounts-and-guides':'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106'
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
    let sha=base, bad=true, offline=false;
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site && u.pathname.startsWith('/api/cad/github/')){
        const a=u.pathname.split('/').pop(),q=req.postDataJSON();
        if(a==='session')return r.fulfill({json:{configured:false,login:null}});
        if(a==='list')return r.fulfill({json:{repo:'Arrow-air/project-caribou',base_sha:sha,pulls:[],
          designs:names.map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
        if(a==='read'){
          reads.push([q.name,q.sha]);
          if(offline && q.name===names[0])return r.fulfill({status:503,json:{error:'Reference unavailable'}});
          return r.fulfill({json:{sha:bad&&q.name==='frame'?newer:q.sha,document:documentFor(bad?'frame':q.name)}});
        }
        errors.push(a);return r.abort();
      }
      if(u.origin===site)return r.continue();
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
    await card.getByText('Preview unavailable',{exact:false}).last().waitFor();
    await button(card,'Retry').nth(1).waitFor();
    assert.equal(await card.getByText(/Preview unavailable/).count(),2);
    assert.deepEqual(bridges,[]);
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
    assert.deepEqual(bridges,['reader','reader']);
    await open.click();await dlg.getByText(/1 body ·/).waitFor();
    const viewer=p.frames().find(f=>f.url().includes('/bridge.html'));
    assert.deepEqual(await viewer.evaluate(()=>window.sections),names.map(k=>[k,k]));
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
    assert.deepEqual(bridges,['reader','reader','editor','editor']);
    assert.equal(reads.length,4);assert(reads.every(([n,s])=>names.includes(n)&&s===base));
    await button(card,'Edit a copy').click();
    await dlg.getByText(/1 body ·/).waitFor();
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
    const draft=await p.evaluate(()=>new Promise(ok=>{
      const op=indexedDB.open('arrow-cad-github',1);
      op.onsuccess=()=>{const q=op.result.transaction('drafts').objectStore('drafts').get('caribou');
        q.onsuccess=()=>ok(q.result);};
    }));
    assert.equal(draft.name,names[1]);assert.equal(draft.before,documentFor(names[1]));
    assert.equal(draft.base_sha,base);assert.equal(JSON.parse(draft.document).features.length,2);
    assert(!draft.document.includes(hashes.frame));assert(draft.document.includes(hashes[names[1]]));
    assert.deepEqual(bridges,['reader','reader','editor','editor','editor']);
    // The other section must be read at the DRAFT base even when main has moved.
    sha=newer;reads.length=0;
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
    console.log('PASS inline assembly: no extra viewer, wrong revisions, manual build, Finish Edit, isolated save, pinned draft reference');
  }finally{await browser.close();web.closeAllConnections();web.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
