// npm run build && npm run test:cad:browser. No accounts, upstream calls or model downloads.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');

const repo='Arrow-air/project-caribou',base_sha='a'.repeat(40),project='caribou',name='frame';
const model={format:'solidcraft/92',params:[],features:[{id:1,name:'Plate',type:'box'}]};
const before=JSON.stringify(model);
const after=JSON.stringify({...model,features:[...model.features,{id:2,name:'Edge',type:'fillet'}]});
const button=(p,label)=>p.getByRole('button',{name:label,exact:true});
async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const browser=await chromium.launch({channel:'chrome'});
  const server=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const site='http://127.0.0.1:'+server.address().port, route='/caribou/overview/cad';
  const issues=[];
  let release;
  const delayed=new Promise(r=>{release=r;});
  try{
    const ctx=await browser.newContext();
    ctx.setDefaultTimeout(9000);
    await ctx.route('**/*',async r=>{
      const q=r.request(),u=new URL(q.url());
      if(u.origin!==site)return r.abort();
      if(!u.pathname.startsWith('/api/cad/github/'))return r.continue();
      const {number}=q.postDataJSON();
      switch(u.pathname.split('/').pop()){
        case 'session':return r.fulfill({json:{configured:false,login:null}});
        case 'read':return r.fulfill({json:{sha:base_sha,document:JSON.stringify({format:'solidcraft/92',params:[],
              features:[{type:'import',step_blob:'blobs/0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00.step'}]})}});
        case 'list':return r.fulfill({json:{repo,base_sha,designs:[{name,path:'pt1.5/cad/solidcraft/frame.json'}],pulls:[]}});
        case 'review':
          if(number===71)await delayed;
          return r.fulfill({json:{number,name,title:'Test PR '+number,before,after,base_sha,
            head_sha:'b'.repeat(40),url:'https://github.com/'+repo+'/pull/'+number}});
        case 'status':return r.fulfill({status:503,json:{error:'No check status'}});
        default:issues.push(u.pathname);return r.abort();
      }
    });
    async function open(){
      const p=await ctx.newPage();
      p.on('dialog',d=>d.accept());
      p.on('pageerror',e=>issues.push(e.message));
      await p.goto(site+'/#'+route,{waitUntil:'domcontentloaded'});
      await p.waitForSelector('.design, .compose');
      assert.equal(await button(p,'View 3D').count(),0);
      return p;
    }
    const a=await open();
    // A draft from before compare-and-swap had no revision or UUID.
    await a.evaluate(d=>new Promise((ok,fail)=>{
      const db=indexedDB.open('arrow-cad-github',1);
      db.onerror=()=>fail(db.error);
      db.onsuccess=()=>{
        const tx=db.result.transaction('drafts','readwrite');
        tx.objectStore('drafts').put(d,d.project);
        tx.oncomplete=()=>{db.result.close();ok();};
        tx.onabort=()=>fail(tx.error);
      };
    }),{version:1,repo,project,name,before,document:after,title:'Original',body:'',base_sha,summary:true,saved_at:Date.now()});
    await a.reload();
    const title=p=>p.getByLabel('Draft title');
    await title(a).waitFor();
    const b=await open(),c=await open();
    await title(a).fill('Newer draft');
    await a.getByText('Saved in this browser',{exact:false}).first().waitFor();
    await button(c,'Discard').click();
    await c.getByText(/Another tab changed/).waitFor();
    await title(b).fill('Stale edit');
    await b.getByText(/Another tab changed/).waitFor();
    assert(await button(b,'Discard').isDisabled());
    assert(await button(b,'Download draft .sc').isEnabled());
    assert(await button(b,'Keep editing').isDisabled());
    await a.reload();
    assert.equal(await title(a).inputValue(),'Newer draft');
    assert.match(await a.locator('.compose').innerText(),/Publishing is off/);
    assert.equal(await button(a,'Open public PR').count(),0);
    console.log('PASS legacy draft, stale edit, stale discard, local recovery and read-only guidance');

    // Resolve two reads in reverse order. Even equal head SHAs don't identify a PR.
    const isFirst=q=>q.url().endsWith('/review') && q.postDataJSON().number===71;
    const change=n=>a.evaluate(hash=>location.hash=hash,route+'?pr='+n);
    const first=a.waitForRequest(isFirst);
    await change(71);await first;
    await change(72);
    await a.getByRole('heading',{name:'Test PR 72'}).waitFor();
    const complete=a.waitForResponse(r=>isFirst(r.request()));
    release();await (await complete).finished();
    await a.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await a.locator('article h2').first().innerText(),'Test PR 72');
    assert.deepEqual(issues,[]);
    console.log('PASS late response cannot replace the selected pull request');
  }finally{
    release();
    await browser.close();
    server.closeAllConnections();server.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
