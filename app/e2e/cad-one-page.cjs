// One page, one next step, and an editor that stays running (Shared CAD Phase 1, items 1.3 and 1.6).
// Offline, fresh profiles. The editor bridge is a stub with the bridge protocol, including reset;
// the counts it keeps show when the editor loads, opens, starts over or is taken over.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');

const hashes={
  frame:'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286',
  'mounts-and-guides':'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106'
};
const names=Object.keys(hashes), base='a'.repeat(40);
const documentFor=name=>JSON.stringify({format:'solidcraft/93',name,params:[],features:[
  {id:1,type:'import',step:'',step_blob:'blobs/'+hashes[name]+'.step'}]});

// The editor: SolidCraft's sample plate when loaded with ?sample, the bridge's requests, and a little
// download progress before it connects.
function editor(){
  const channel=new MessageChannel(), port=channel.port1;
  const sample={format:'solidcraft/93',name:'Sample Plate',params:[{name:'width',expr:'80 mm'}],features:[{id:1,name:'Plate',type:'box'}]};
  let doc=new URLSearchParams(location.search).has('sample')?JSON.parse(JSON.stringify(sample)):null;
  let section=null, revision=1, document=1, opened='';
  window.calls=[];
  // An edit in SolidCraft: the design gains a feature and the revision moves.
  window.edit=()=>{doc={...doc,features:[...doc.features,{id:9,name:'Edit',type:'scale'}]};revision++;};
  const at=()=>({document_id:'d'+document,revision,...(section?{location:'section'}:{})});
  port.onmessage=async({data:{id,method,args}})=>{
    window.calls.push(method);
    let result={};
    if(method==='capabilities')result={operations:['independent','undoIndependent','reset']};
    if(method==='reset'){doc=null;section=null;document++;revision++;result=at();}
    if(method==='assembly'){
      await new Promise(r=>setTimeout(r,window.openDelay??1200));
      section=args.section;doc=JSON.parse(args.text);opened=args.text;document++;revision++;result=at();
    }
    if(method==='import'){doc=JSON.parse(args.text);section=null;document++;revision++;result={errors:0,...at()};}
    if(method==='revision')result=at();
    if(method==='inspect')result={params:(doc?.params||[]).map(p=>({name:p.name,expression:p.expr,model:false})),bodies:[{name:'b'}],timeline:doc?.features||[]};
    if(method==='set'){doc.params=doc.params.map(p=>p.name===args.name?{...p,expr:args.expression}:p);revision++;result=at();}
    if(method==='export'){
      const text=JSON.stringify(doc);
      result={...at(),text,dirty:false,changed:!!section && text!==JSON.stringify(JSON.parse(opened))};
    }
    if(method==='display')result={count:1,bodies:[{name:'b',visible:true,tolerance:0.05,
      positions:new Float32Array([0,0,0,1,0,0,0,1,0]),index:new Uint16Array([0,1,2])}]};
    port.postMessage({id,result});
  };
  let loaded=0;
  const step=setInterval(()=>{
    loaded+=30e6;
    parent.postMessage({type:'cad-loading',loaded:Math.min(loaded,90e6),total:90e6},'*');
    if(loaded>=90e6){clearInterval(step);parent.postMessage('arrow.cad.v1','*',[channel.port2]);}
  },120);
}
// The 3D comparison's mesh reader.
function reader(){
  const channel=new MessageChannel(), port=channel.port1;
  port.onmessage=({data:{method,request}})=>{
    if(method==='load')port.postMessage({count:1});
    if(method==='mesh')port.postMessage({request,count:1,meshes:[{name:'b',visible:true,tolerance:0.05,
      positions:new Float32Array([0,0,0,1,0,0,0,1,0]),index:new Uint16Array([0,1,2])}]});
  };
  parent.postMessage('arrow.package.v1','*',[channel.port2]);
}

const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function until(ok,what){
  for(let i=0;i<300 && !(await ok());i++)await new Promise(r=>setTimeout(r,25));
  assert(await ok(),what);
}

async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const web=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>web.once('listening',ok));
  const site='http://127.0.0.1:'+web.address().port;
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  let stale=false;
  // A fresh profile with the stubs; loads counts every editor bridge the page asks for.
  async function profile(options={}){
    const ctx=await browser.newContext({viewport:{width:1440,height:900},...options});
    const loads=[], errors=[];
    await ctx.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site && u.pathname.startsWith('/api/cad/github/')){
        const action=u.pathname.split('/').pop(),q=req.postDataJSON();
        if(action==='session')return r.fulfill({json:{configured:true,dual:true,pilot:true,login:null}});
        if(action==='list')return r.fulfill({json:{repo:'Arrow-air/project-caribou',base_sha:base,pulls:[{number:7,title:'Wider guide'}],
          designs:names.map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'})),...(stale?{staleAt:Date.UTC(2026,11,16,12)}:{})}});
        if(action==='read')return r.fulfill({json:{sha:q.sha,document:documentFor(q.name)}});
        if(action==='publish-options')return r.fulfill({json:{managed:'sign-in',pilot:true,credit:null,repo:'Arrow-air/cad-submissions-caribou',
          login:null,personal:{state:'connect',cla:null}}});
        errors.push('api '+action);return r.abort();
      }
      if(u.origin===site)return r.continue();
      if(u.hostname==='cad-editor.arrowair.com' && u.pathname==='/bridge.html'){
        const mesh=u.searchParams.has('mesh');
        if(!mesh)loads.push(u.search);
        return r.fulfill({contentType:'text/html',body:'<script>('+(mesh?reader:editor)+')()</script>'});
      }
      return r.abort();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>d.accept());
    await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
    const bridge=()=>p.frames().find(f=>f.url().includes('/bridge.html') && !f.url().includes('mesh'));
    const calls=async method=>(await bridge().evaluate(()=>window.calls)).filter(c=>c===method).length;
    return {ctx,p,loads,errors,bridge,calls,card:p.getByLabel('Caribou assembly',{exact:true}),
      next:p.getByRole('region',{name:'Next step'}),dialog:p.getByRole('dialog',{name:'SolidCraft workspace'})};
  }
  try{
    // ---- The page: model first, one next step, one status line, the rest folded away ----
    let {ctx,p,loads,errors,bridge,calls,card,next,dialog}=await profile();
    await next.getByRole('heading',{name:'New to SolidCraft? Start with a practice plate'}).waitFor();
    const practice=button(next,'Practice on a sample plate →');
    assert.equal(await practice.getAttribute('class'),'primary','Practice is the one primary action on a first visit');
    assert.match(await p.locator('.status-line').innerText(),/^Publishing pilot: invited contributors can propose changes\./);
    assert.equal(await p.locator('.status-line').count(),1);
    assert.equal(await button(p,'Connect GitHub').count(),0,'Connect GitHub only inside the GitHub path of Propose');
    assert.equal(await button(card,'Open in SolidCraft').getAttribute('class'),'launch','Open in SolidCraft is not a second primary button');
    const more=p.locator('details.more'), about=p.locator('details.about');
    assert.equal(await more.evaluate(d=>d.open),false);
    assert.equal(await about.evaluate(d=>d.open),false);
    assert.equal(await p.locator('input[type=file][accept=".sc"]').count(),1,'desktop import still reachable');
    await more.locator('summary').click();
    for(const name of ['Work in SolidCraft on your computer','Work with an AI agent','Review a pull request'])
      await more.getByRole('heading',{name}).waitFor();
    await more.getByRole('link',{name:'#7 · Wider guide'}).waitFor();
    await about.locator('summary').click();
    await about.getByText(/without Fusion's feature history/).waitFor();
    await about.getByText('Not a manufacturing release.').waitFor();
    assert.deepEqual(loads,[],'no editor before any intent');
    console.log('PASS one page: model first, Practice the one primary action, one status line, more ways and about folded, no Connect GitHub, no editor yet');

    // ---- Practice: hovering loads the editor with the sample plate; the click takes it over ----
    await practice.hover();
    await until(()=>loads.length===1,'the editor loads on hover');
    assert.equal(loads[0],'?sample');
    await practice.click();
    await dialog.waitFor();
    await dialog.getByText(/^(Downloading SolidCraft · \d+ MB of 90 MB|Starting SolidCraft|Opening the practice plate|\d bod)/).first().waitFor();
    const width=dialog.getByLabel('width',{exact:true});
    await width.waitFor();
    assert.equal(await calls('import'),0,'the sample plate the editor loaded with, taken over');
    await width.fill('96 mm');await width.press('Enter');
    await until(async()=>(await calls('set'))===1,'width set');
    await button(dialog,'Review draft').click();
    await dialog.waitFor({state:'hidden'});
    await button(p,'Try another width').click();
    await width.waitFor();
    assert.equal(await calls('import'),0,'Try another width takes over the plate as saved');
    assert.equal(await calls('reset'),0);
    await button(dialog,'Close').click();await dialog.waitFor({state:'hidden'});
    await button(p,'Finish practice').click();
    await button(next,'Practice on a sample plate →').waitFor();
    assert.equal(await button(next,'Practice on a sample plate →').getAttribute('class'),null,'after practice, Practice is secondary');
    assert.equal(loads.length,1,'one editor for everything so far');
    console.log('PASS practice: editor loaded on hover with the sample plate, taken over by the click, Try another width reuses it');

    // ---- Select Frame: it opens in the background; Edit a copy takes it over ----
    await card.locator('.layer .select').filter({hasText:'Frame'}).click();
    await next.getByText('Frame selected.').waitFor();
    await next.getByText(/^Opening Frame in SolidCraft in the background · usually about 40 s/).waitFor();
    await next.getByText('Frame is open in SolidCraft and ready to edit.').waitFor();
    assert.equal(await calls('reset'),1,'the practice plate closed first');
    assert.equal(await calls('assembly'),1);
    await button(card,'Edit a copy').click();
    await dialog.getByText(/^1 body · 1 feature$/).waitFor();
    assert.equal(await calls('assembly'),1,'Edit a copy took over the background open');
    await dialog.getByLabel('Commit message').fill('Frame edit');
    await bridge().evaluate(()=>window.edit());
    await dialog.getByText(/^1 body · 2 features$/).waitFor();
    await button(dialog,'Review draft').click();
    await p.getByText(/Saved in this browser/).first().waitFor();
    // Keep editing: SolidCraft still has exactly the saved draft, so the same design is taken over.
    await button(p,'Keep editing').click();
    await dialog.getByText(/^1 body · 2 features$/).waitFor();
    assert.equal(await calls('assembly'),1,'Keep editing takes over the saved design');
    assert.equal(await calls('reset'),1);
    await button(dialog,'Close').click();await dialog.waitFor({state:'hidden'});
    // A different section afterwards: the same editor starts over (reset) and opens it.
    await button(p,'Discard').click();
    await card.locator('.layer .select').filter({hasText:'Mounts and guides'}).click();
    await next.getByText('Mounts and guides is open in SolidCraft and ready to edit.').waitFor();
    assert.equal(await calls('assembly'),2);
    assert.equal(await calls('reset'),2);
    assert.equal(loads.length,1,'still the first editor');
    // Selecting and right away choosing Download .sc: no background open for it.
    const opened=await calls('assembly');
    await card.locator('.layer .select').filter({hasText:'Frame'}).click();
    await button(card,'Download .sc').click();
    await p.waitForTimeout(2500);
    assert.equal(await calls('assembly'),opened,'no background open after Download .sc');
    assert.equal(await next.getByText(/in the background/).count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS warm editor: Frame opened on selection and taken over by Edit, Keep editing reuses the saved design, '+
      'another section resets the same editor, a quick Download .sc starts no background open');
    await ctx.close();

    // ---- A phone: view, select and review; editing works on a computer; no editor loads ----
    ({ctx,p,loads,errors,card,next}=await profile({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}));
    await next.getByText('Editing works on a computer.').waitFor();
    assert.equal(await button(p,'Practice on a sample plate →').count(),0);
    assert.equal(await button(card,'Open in SolidCraft').count(),0);
    await card.locator('.layer .select').filter({hasText:'Frame'}).click();
    await card.locator('.foot').getByText('Editing works on a computer',{exact:true}).waitFor();
    assert.equal(await button(card,'Edit a copy').count(),0);
    assert(await button(card,'Download .sc').isVisible());
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scrolling');
    await p.waitForTimeout(800);
    assert.deepEqual(loads,[],'no 89 MB engine on a phone');
    assert.deepEqual(errors,[]);
    console.log('PASS phone: Editing works on a computer, selection and Download .sc work, no editor loaded');
    await ctx.close();

    // ---- Save-Data: nothing loads ahead of a click; Edit a copy still opens the editor ----
    ({ctx,p,loads,errors,card,next,dialog}=await profile({}));
    await ctx.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true,effectiveType:'4g'}}));
    await p.reload({waitUntil:'domcontentloaded'});
    await card.locator('.layer .select').filter({hasText:'Frame'}).click();
    await button(card,'Edit a copy').hover();
    await p.waitForTimeout(900);
    assert.deepEqual(loads,[],'no editor ahead of a click with Save-Data');
    await button(card,'Edit a copy').click();
    await dialog.getByText(/^1 body · 1 feature$/).waitFor();
    assert.deepEqual(loads,['']);
    await button(dialog,'Close').click();
    assert.deepEqual(errors,[]);
    console.log('PASS Save-Data: no editor before a click, Edit a copy opens one');
    await ctx.close();

    // ---- GitHub unavailable: still one status line, with Refresh ----
    stale=true;
    ({ctx,p,errors}=await profile());
    const line=p.locator('.status-line');
    await line.getByText(/GitHub is unavailable\. Showing the last verified snapshot from/).waitFor();
    assert.equal(await line.count(),1);
    await button(line,'Refresh').waitFor();
    assert.match(await line.innerText(),/Publishing pilot/);
    assert.deepEqual(errors,[]);
    console.log('PASS stale GitHub: one status line with the snapshot time and Refresh');
    await ctx.close();
  }finally{await browser.close();web.closeAllConnections();web.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
