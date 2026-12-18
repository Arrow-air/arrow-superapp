// Linked parts, offline in a fresh profile: Caribou main's real section JSON and published body
// names, stub editor bridges (never a CAD engine). A battery guide says Used in 6 places and marks
// all six; Edit all drafts 6 changed / 14 unchanged; Make this one independent (with Undo) drafts
// 1 / 19; an edit nobody chose stops before Review draft; an older bridge never offers it.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');

const fixture=name=>readFileSync(__dirname+'/../scripts/cad/test/fixtures/caribou-pt15/'+name,'utf8');
const sources={frame:fixture('frame.json'),'mounts-and-guides':fixture('mounts-and-guides.json')};
const docs={base:sources['mounts-and-guides'],all:fixture('mounts-edit-all.json'),one:fixture('mounts-independent.json')};
const shown=Object.fromEntries(Object.entries(JSON.parse(fixture('display-names.json'))).map(([k,v])=>[k,v.names]));
const base='a'.repeat(40);
const LB='ST-MOUNT-004-BatGuide_v4_B [ST-MOUNT-004-BatGuide_v4_B] (06_Mounts_and_guides:1/ST-MOUNT-004-BatGuide_v4_B (x6)/'+
  'ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P])';
const inline=v=>JSON.stringify(v).replace(/</g,'\\u003c');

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
// The editor bridge: a new one (capabilities, independent, undoIndependent) or an old one.
function editor(docs,old){
  const channel=new MessageChannel(),port=channel.port1;
  let revision=1,state='all';
  window.calls=[];
  const rev=()=>({document_id:'section',revision,location:'section'});
  port.onmessage=({data:{id,method,args}})=>{
    window.calls.push(method);
    const reply=result=>port.postMessage({id,result}), fail=error=>port.postMessage({id,error});
    if(method==='assembly'||method==='import'){window.opened=JSON.parse(args.text).name;return reply(rev());}
    if(method==='revision')return reply(rev());
    if(method==='inspect')return reply({params:[],bodies:[{name:'guide'}],timeline:[1]});
    if(method==='export')return reply({...rev(),dirty:false,changed:!!window.changed,
      text:window.changed?(state==='one'?docs.one:docs.all):docs.base});
    if(method==='saved')return reply({});
    if(!old&&method==='capabilities')return reply({operations:['independent','undoIndependent']});
    if(!old&&method==='independent'){window.independent=args;state='one';revision++;
      return reply({component:40,occurrence:41,name:'ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]',revision});}
    if(!old&&method==='undoIndependent'){state='all';revision++;return reply(rev());}
    fail(method==='display'?'Display capture unavailable.':'Unknown CAD operation.');
  };
  parent.postMessage('arrow.cad.v1','*',[channel.port2]);
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});

async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const web=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>web.once('listening',ok));
  const site='http://127.0.0.1:'+web.address().port;
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:900}});
    p.setDefaultTimeout(15000);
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
      // The airframe's display meshes in storage are real objects this test does not carry (and doesn't need).
      return r.abort();
    });
    await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
    const card=p.getByLabel('Caribou assembly',{exact:true}), layers=card.locator('.layer');
    const dlg=p.getByRole('dialog',{name:'SolidCraft workspace'}), foot=card.locator('.foot');
    // Caribou main's real sections: their published overview layers (public/cad/pt15, served by the
    // app itself) show at once under the published body names, with no SolidCraft build. Every call
    // follows a fresh page or Discard: wait for that new view, never the one going away (marked).
    async function build(){
      await p.waitForFunction(()=>{const el=document.querySelector('section[aria-label="Caribou assembly"]');return !!el&&!el.dataset.seen;});
      await card.locator('.count').filter({hasText:/^83 bodies$/}).waitFor();
      for(let i=0;i<2;i++)await layers.nth(i).locator('summary').waitFor();
      assert.equal(await button(card,'Build preview').count(),0);
      await card.evaluate(el=>{el.dataset.seen='1';});
    }
    async function pickGuide(){
      const parts=layers.nth(1);
      if(!await parts.locator('details').evaluate(d=>d.open))await parts.locator('summary').click();
      await card.getByRole('button',{name:LB,exact:true}).click();
      await foot.getByText('Used in 6 places',{exact:true}).waitFor();
    }
    const bridgeFrame=()=>p.frames().find(f=>f.url().includes('/bridge.html') && !f.url().includes('mesh='));
    async function review(){
      await dlg.getByLabel('Commit message').fill('Battery guide');
      await bridgeFrame().evaluate(()=>{window.changed=true;});
      await button(dlg,'Review draft').click();
    }
    const summary=p.getByLabel('Engineering change summary');

    await build();
    // Know before editing: part number, Used in 6 places, all six marked. Nothing extra for a single part.
    await pickGuide();
    await foot.getByText('ST-MOUNT-004',{exact:true}).waitFor();
    await foot.getByText('BatGuide_v4_B',{exact:true}).waitFor();
    assert.equal(await card.locator('.parts button.related').count(),6);
    await card.getByRole('button',{name:'ST-MOUNT-001-Nose_Mount_A8_GPS [Nose_Mount_A8_GPS]',exact:true}).click();
    await foot.getByText('ST-MOUNT-001',{exact:true}).waitFor();
    assert.equal(await foot.getByText(/Used in/).count(),0);
    assert.equal(await card.locator('.parts button.related').count(),0);
    await button(card,'Edit a copy').waitFor();
    // Selecting a part loads the editor ahead of a click, and it says it can make one placement
    // independent: the card offers that before any edit. (An older bridge never gets it: below.)
    await pickGuide();
    await button(card,'Make this one independent').waitFor();

    // Edit all 6: the editor says so, Review draft needs no second question, 6 changed / 14 unchanged.
    await button(card,'Edit all 6').click();
    await dlg.getByText('changes all 6 placements.',{exact:false}).waitFor();
    await button(dlg,'Make this one independent').waitFor();
    await review();
    await summary.locator('.placements').filter({hasText:'6 changed · 14 unchanged'}).waitFor();
    await summary.getByText('This edit changes all 6 placements of ST-MOUNT-004 BatGuide_v4_B.').waitFor();
    await p.getByText('Preview the generated summary').click();
    assert.match(await p.locator('pre').textContent(),/\*\*Placements:\*\* 6 changed · 14 unchanged \(20 placed bodies\)/);
    await button(p,'Discard').click();

    // Make this one independent from the assembly view (the editor said it can), Undo, again, 1 / 19.
    await build();
    await pickGuide();
    await button(card,'Make this one independent').click();
    await dlg.getByText('BatGuide_LB_P is now its own part.').waitFor();
    assert.deepEqual(await bridgeFrame().evaluate(()=>window.independent),{component:22,path:[2,21,26]});
    await button(dlg,'Undo').click();
    await dlg.getByText('changes all 6 placements.',{exact:false}).waitFor();
    await button(dlg,'Make this one independent').click();
    await dlg.getByText('the other 5 stay linked as ST-MOUNT-004 BatGuide_v4_B.',{exact:false}).waitFor();
    await review();
    await summary.locator('.placements').filter({hasText:'1 changed · 19 unchanged'}).waitFor();
    await summary.getByText(/ST-MOUNT-004 BatGuide_v4_B at BatGuide_LB_P now has its own definition/).waitFor();
    assert.equal(await summary.getByText(/changes all/).count(),0);
    await button(p,'Discard').click();

    // Never silently: an edit to the shared guide that nobody chose stops before Review draft.
    await build();
    await layers.nth(1).locator('.select').click();
    await button(card,'Edit a copy').click();
    await dlg.getByText(/\d+ bod(y|ies) ·/).waitFor();
    await review();
    await dlg.getByText('This edit changes all 6 placements of ST-MOUNT-004 BatGuide_v4_B.',{exact:false}).waitFor();
    assert.equal(await summary.count(),0);
    // A click event on the button itself: on CI's software GPU a pointer click just as the warning
    // appeared sometimes never reached it (4 of 9 runs; never locally). This step is about what
    // Review draft anyway does, not where a pointer lands.
    await button(dlg,'Review draft anyway').dispatchEvent('click');
    await summary.locator('.placements').filter({hasText:'6 changed · 14 unchanged'}).waitFor();
    await button(p,'Discard').click();

    // An older editor bridge: Used in 6 places and Edit all, never Make this one independent.
    old=true;
    await build();
    await pickGuide();
    await button(card,'Edit all 6').click();
    await dlg.getByText('changes all 6 placements.',{exact:false}).waitFor();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('arrow.cad.bridge.independent')||'{}')['https://cad-editor.arrowair.com']===false);
    assert.equal(await button(dlg,'Make this one independent').count(),0);
    await button(dlg,'Close').click();await dlg.waitFor({state:'hidden'});
    await pickGuide();
    assert.equal(await button(card,'Make this one independent').count(),0);
    await button(card,'Edit all 6').waitFor();

    // Phone: the part, Used in 6 places and both choices fit without sideways scrolling.
    old=false;
    await p.evaluate(()=>localStorage.setItem('arrow.cad.bridge.independent',JSON.stringify({'https://cad-editor.arrowair.com':true})));
    await p.reload({waitUntil:'domcontentloaded'});
    await p.setViewportSize({width:390,height:844});
    await build();
    await pickGuide();
    await button(card,'Make this one independent').waitFor();
    assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth));
    for(const name of ['Edit all 6','Make this one independent','Download .sc'])assert(await button(card,name).isVisible());
    assert.deepEqual(errors,[]);
    console.log('PASS linked parts: Used in 6 places with six marked, Edit all 6/14, Make this one independent with Undo 1/19, '+
      'unchosen linked edit stops before Review draft, older bridge offers Edit all only, phone layout');
  }finally{await browser.close();web.closeAllConnections();web.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
