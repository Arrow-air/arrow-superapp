// Linked sketches at Review draft, offline in a fresh profile: Caribou main's real section JSON,
// real SolidCraft drafts of the pilot cut (sketched on a face with its edges projected, and the
// same after Break Link) and stub editor bridges (never a CAD engine). The draft with links is not
// saved; the person reads why and converts it with one button, or keeps editing. A conversion that
// fails, an older bridge and a link outside a sketch get the steps instead, and save nothing.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');

const fixture=name=>readFileSync(__dirname+'/../scripts/cad/test/fixtures/caribou-pt15/'+name,'utf8');
const sources={frame:fixture('frame.json'),'mounts-and-guides':fixture('mounts-and-guides.json')};
const linked=fixture('mounts-cut-linked.json');
const outside=JSON.stringify({...JSON.parse(linked),links:['../power.sc']});
const docs={base:sources['mounts-and-guides'],linked,unlinked:fixture('mounts-cut-unlinked.json'),outside};
const shown=Object.fromEntries(Object.entries(JSON.parse(fixture('display-names.json'))).map(([k,v])=>[k,v.names]));
const base='a'.repeat(40);
const LB='ST-MOUNT-004-BatGuide_v4_B [ST-MOUNT-004-BatGuide_v4_B] (06_Mounts_and_guides:1/ST-MOUNT-004-BatGuide_v4_B (x6)/'+
  'ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P])';
const inline=v=>JSON.stringify(v).replace(/</g,'\\u003c');
const NOTICE='This sketch is linked to edges of the model. Arrow can\'t check linked sketches yet, so they\'ll be converted to plain lines; '+
  'the shape doesn\'t change.';
const STEPS='Arrow can\'t check linked sketches yet. In SolidCraft, edit the sketch, right-click one of its projected (purple) edges, '+
  'choose Break Link and finish the sketch; the shape doesn\'t change.';

// Display triangles under the published body names, one small triangle each.
function reader(names){
  const channel=new MessageChannel(),port=channel.port1;
  let list=[];
  port.onmessage=({data:{method,text,request}})=>{
    if(method==='load'){list=names[JSON.parse(text).name==='01_Frame'?'frame':'mounts-and-guides'];port.postMessage({count:list.length});}
    if(method==='mesh')port.postMessage({request,count:list.length,meshes:list.map((name,i)=>({name,visible:true,tolerance:0.05,
      positions:new Float32Array([i*3,list.length,0,i*3+2,list.length,0,i*3,list.length+2,0]),index:new Uint16Array([0,1,2])}))});
  };
  parent.postMessage('arrow.package.v1','*',[channel.port2]);
}
// The editor bridge: exports the section, then the edit the test sets (window.edit), and converts
// linked sketches when it is new enough to (window.fail makes that go wrong, as the real one says).
function editor(docs,old){
  const channel=new MessageChannel(),port=channel.port1;
  let revision=1;
  window.calls=[];window.edit='base';
  const rev=()=>({document_id:'section',revision,location:'section'});
  port.onmessage=({data:{id,method,args}})=>{
    window.calls.push(method);
    const reply=result=>port.postMessage({id,result}), fail=error=>port.postMessage({id,error});
    if(method==='assembly'||method==='import')return reply(rev());
    if(method==='revision')return reply(rev());
    if(method==='inspect')return reply({params:[],bodies:[{name:'guide'}],timeline:[1,2,3]});
    if(method==='export')return reply({...rev(),dirty:false,changed:window.edit!=='base',text:docs[window.edit]});
    if(method==='saved')return reply({});
    if(method==='capabilities')return reply({operations:old?['independent','undoIndependent']:['independent','undoIndependent','unlinkSketches']});
    if(!old&&method==='independent')return reply({component:40,occurrence:41,name:'x',revision});
    if(!old&&method==='unlinkSketches'){
      window.converted=args;
      if(window.fail)return fail('Converting the links would have changed the model, so nothing changed.');
      window.edit='unlinked';revision++;
      return reply({sketches:args.sketches,revision});
    }
    fail(method==='display'?'Display capture unavailable.':'Unknown CAD operation.');
  };
  parent.postMessage('arrow.cad.v1','*',[channel.port2]);
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const idb=(p,key)=>p.evaluate(key=>new Promise((ok,fail)=>{
  const open=indexedDB.open('arrow-cad-github',1);
  open.onerror=()=>fail(open.error);
  open.onsuccess=()=>{
    const tx=open.result.transaction('drafts','readonly'), g=tx.objectStore('drafts').get(key);
    tx.oncomplete=()=>{open.result.close();ok(g.result);};
    tx.onabort=()=>fail(tx.error);
  };
}),key);

async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const {linkedSketches}=await import('../scripts/cad/design-links.mjs');
  const web=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>web.once('listening',ok));
  const site='http://127.0.0.1:'+web.address().port;
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:900}});
    const timeout=15000;
    p.setDefaultTimeout(timeout);
    const errors=[];
    let old=false;
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>d.accept());
    await p.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site && u.pathname.startsWith('/api/cad/github/')){
        const a=u.pathname.split('/').pop(),q=req.postDataJSON();
        if(a==='session')return r.fulfill({json:{configured:false,login:null}});
        if(a==='list')return r.fulfill({json:{repo:'Arrow-air/project-caribou',base_sha:base,pulls:[],
          designs:Object.keys(sources).map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
        if(a==='read')return r.fulfill({json:{sha:q.sha,document:sources[q.name]}});
        errors.push(a);return r.abort();
      }
      if(u.origin===site)return r.continue();
      if(u.hostname==='cad-editor.arrowair.com' && u.pathname==='/bridge.html'){
        const body=u.searchParams.get('mesh')==='inline' ? '('+reader+')('+inline(shown)+')' : '('+editor+')('+inline(docs)+','+old+')';
        return r.fulfill({contentType:'text/html',body:'<script>'+body+'</script>'});
      }
      return r.abort();
    });
    await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
    const card=p.getByLabel('Caribou assembly',{exact:true}), layers=card.locator('.layer');
    const dlg=p.getByRole('dialog',{name:'SolidCraft workspace'});
    const summary=p.getByLabel('Engineering change summary');
    const bridgeFrame=()=>p.frames().find(f=>f.url().includes('/bridge.html') && !f.url().includes('mesh='));
    const notice=dlg.locator('.sketch-links');
    // The notice pushes the editor iframe down. Chrome can still route a pointer event
    // into the old frame bounds after the button has appeared. Repeat only the hover
    // until the button receives it, then click once, sharing the original action budget.
    async function clickNotice(name){
      const target=button(notice,name), deadline=performance.now()+timeout;
      const remaining=()=>{
        const ms=deadline-performance.now();
        if(ms<=0)throw Error('Pointer did not reach the sketch notice: '+name);
        return Math.ceil(ms);
      };
      do{
        await target.hover({timeout:remaining()});
      }while(!await target.evaluate(el=>el.matches(':hover'),undefined,{timeout:remaining()}));
      await target.click({timeout:remaining()});
    }
    // Edit all 6 battery guides (no second question about the shared part), then the cut. Caribou
    // main's real sections show their published overview layers (public/cad/pt15, served by the app
    // itself) under the published body names, with no SolidCraft build: on a fresh page and after
    // Discard a new view (wait for it, never the one going away, marked); Close keeps the view.
    async function open(fresh=true){
      if(fresh)await p.waitForFunction(()=>{const el=document.querySelector('section[aria-label="Caribou assembly"]');return !!el&&!el.dataset.seen;});
      await card.locator('.count').filter({hasText:/^83 bodies$/}).waitFor();
      assert.equal(await button(card,'Build preview').count(),0);
      await card.evaluate(el=>{el.dataset.seen='1';});
      const parts=layers.nth(1);
      if(!await parts.locator('details').evaluate(d=>d.open))await parts.locator('summary').click();
      await card.getByRole('button',{name:LB,exact:true}).click();
      await button(card,'Edit all 6').click();
      await dlg.getByText('changes all 6 placements.',{exact:false}).waitFor();
      await dlg.getByText(/\d+ bod(y|ies) ·/).waitFor();
    }
    async function review(edit){
      await dlg.getByLabel('Commit message').fill('Cable path through the battery guides');
      await bridgeFrame().evaluate(edit=>{window.edit=edit;},edit);
      await button(dlg,'Review draft').click();
    }
    const calls=async name=>(await bridgeFrame().evaluate(()=>window.calls)).filter(c=>c===name).length;

    // A face sketch with projected edges: Review draft stops and says why, nothing is saved.
    await open();
    await review('linked');
    await notice.getByText(NOTICE).waitFor();
    assert.equal(await notice.getAttribute('role'),'alert');
    assert.equal(await summary.count(),0);
    assert.equal(await idb(p,'caribou/mounts-and-guides'),undefined);
    // Keep editing: nothing converted, nothing saved; Review draft asks again.
    await clickNotice('Keep editing');
    await notice.waitFor({state:'hidden'});
    assert.equal(await calls('unlinkSketches'),0);
    await button(dlg,'Review draft').click();
    await notice.getByText(NOTICE).waitFor();
    // Convert: exactly the linked sketch, then the draft saves with plain lines.
    await clickNotice('Convert to plain lines');
    await summary.locator('.placements').filter({hasText:'6 changed · 14 unchanged'}).waitFor();
    assert.deepEqual(await bridgeFrame().evaluate(()=>window.converted),{sketches:[40]});
    assert.equal(await calls('unlinkSketches'),1);
    const saved=await idb(p,'caribou/mounts-and-guides');
    assert.equal(saved.document,docs.unlinked);
    assert.deepEqual(linkedSketches(saved.document),{sketches:[],other:0});
    await button(p,'Discard').click();
    console.log('PASS linked sketch: Review draft stops with one sentence, Keep editing, Convert saves plain lines (6 changed / 14 unchanged)');

    // The conversion fails: the editor's reason and the steps in SolidCraft, no second try, nothing saved.
    await open();
    await bridgeFrame().evaluate(()=>{window.fail=true;});
    await review('linked');
    await clickNotice('Convert to plain lines');
    await notice.getByText('Converting the links would have changed the model, so nothing changed.').waitFor();
    await notice.getByText(STEPS,{exact:false}).waitFor();
    assert.equal(await calls('unlinkSketches'),1);
    assert.equal(await button(notice,'Convert to plain lines').count(),0);
    assert.equal(await summary.count(),0);
    assert.equal(await idb(p,'caribou/mounts-and-guides'),undefined);
    await clickNotice('Keep editing');
    await notice.waitFor({state:'hidden'});

    // Links outside a sketch: not offered for conversion.
    await review('outside');
    await notice.getByText('This design links to geometry outside its sketches',{exact:false}).waitFor();
    assert.equal(await button(notice,'Convert to plain lines').count(),0);
    assert.equal(await summary.count(),0);
    await button(dlg,'Close').click();await dlg.waitFor({state:'hidden'});
    console.log('PASS a failed conversion and a link outside a sketch: the steps in SolidCraft, nothing saved');

    // An older editor bridge, without the conversion: the steps in SolidCraft instead.
    old=true;
    await open(false);
    await review('linked');
    await notice.getByText('This sketch is linked to edges of the model. '+STEPS).waitFor();
    assert.equal(await button(notice,'Convert to plain lines').count(),0);
    assert.equal(await summary.count(),0);
    // A narrow window: the sentence and both buttons fit without sideways scrolling.
    old=false;
    await button(dlg,'Close').click();await dlg.waitFor({state:'hidden'});
    await p.reload({waitUntil:'domcontentloaded'});
    await p.setViewportSize({width:390,height:844});
    await open();
    await review('linked');
    await notice.getByText(NOTICE).waitFor();
    for(const name of ['Convert to plain lines','Keep editing'])assert(await button(notice,name).isVisible());
    assert(await notice.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.deepEqual(errors,[]);
    console.log('PASS older bridge: Break Link steps, no conversion; a 390 px window fits the notice');
  }finally{await browser.close();web.closeAllConnections();web.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
