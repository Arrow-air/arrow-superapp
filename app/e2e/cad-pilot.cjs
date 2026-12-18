// Production build, real DOM and IndexedDB, isolated profiles. No external access.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
const project='caribou',name='frame',repo='Arrow-air/project-caribou',base_sha='b'.repeat(40);
const before=JSON.stringify({format:'solidcraft/92',features:[{type:'box',id:1,name:'Plate'}],params:[]});
const after=JSON.stringify({...JSON.parse(before),params:[{name:'Width',expr:'44 mm'}]});

async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const browser=await chromium.launch({channel:'chrome'});
  const server=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>server.once('listening',ok));
  const site='http://127.0.0.1:'+server.address().port;
  try{
    for(const mode of ['managed','personal','restricted']){
      const ctx=await browser.newContext();
      const p=await ctx.newPage();
      p.setDefaultTimeout(8000);
      const issues=[],checks=[],writes=[],prompts=[];
      let accept=false;
      p.on('pageerror',e=>issues.push(e.message));
      p.on('dialog',d=>{prompts.push(d.message());return accept?d.accept():d.dismiss()});
      await ctx.route('**/*',async r=>{
        const q=r.request(),url=new URL(q.url());
        if(url.origin!==site)return r.abort();
        if(!url.pathname.startsWith('/api/cad/github/'))return r.continue();
        const data=q.postDataJSON();
        switch(url.pathname.split('/').pop()){
          case 'read':return r.fulfill({json:{sha:base_sha,document:JSON.stringify({format:'solidcraft/92',params:[],
              features:[{type:'import',step_blob:'blobs/0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00.step'}]})}});
          case 'list':return r.fulfill({json:{repo,base_sha,pulls:[],designs:[{name,path:'cad/solidcraft/frame.json'}]}});
          case 'session':return r.fulfill({json:{configured:true,dual:true,pilot:true,login:mode==='managed'?null:'dev'}});
          case 'publish-options':return r.fulfill({json:{managed:mode==='managed'?'ready':'restricted',pilot:true,
            credit:{name:null,anonymous:'Arrow member 64'},repo:'Arrow-air/cad-submissions-caribou',login:'dev',
            personal:mode==='personal'?{repo:'dev/project-caribou',state:'ready',cla:'signed',fork:'ok',app:'ok'}:
              {repo:'dev/project-caribou',state:'restricted',cla:null}}});
          case 'check':
            checks.push(data);
            if(checks.length===1)return r.fulfill({status:422,json:{error:'Feature 2 failed to rebuild.'}});
            return r.fulfill({json:{version:'0.65.0',features:2,bodies:63,warnings:1,until:Date.now()+900000}});
          case 'publish':
            writes.push(data);
            if(writes.length===1)return r.abort();
            return r.fulfill({json:{number:101,title:'Test',url:'https://github.com/'+repo+'/pull/101',head_sha:'a'.repeat(40)}});
          default:issues.push(url.pathname);return r.abort();
        }
      });
      await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
      await p.locator('.design').waitFor();
      await p.evaluate(d=>new Promise((ok,fail)=>{
        const req=indexedDB.open('arrow-cad-github',1);
        req.onsuccess=()=>{
          const tx=req.result.transaction('drafts','readwrite');
          tx.objectStore('drafts').put(d,d.project);tx.oncomplete=()=>{req.result.close();ok()};tx.onabort=fail;
        };req.onerror=fail;
      }),{version:1,project,name,repo,base_sha,document:after,before,title:'Test',body:'Example',summary:false,saved_at:Date.now()});
      const button=name=>p.getByRole('button',{name,exact:true});
      const check=button('Check geometry'),publish=button('Open public PR');
      async function open(){
        await p.reload({waitUntil:'domcontentloaded'});
        if(mode!=='managed')await p.getByLabel('Use my GitHub account',{exact:true}).check();
      }
      await open();
      if(mode==='restricted'){
        await p.getByText(/This GitHub account isn’t in the pilot/).waitFor();
        assert.equal(await check.count(),0);assert.equal(await publish.count(),0);assert.deepEqual(issues,[]);
        await ctx.close();console.log('PASS non-pilot denied');continue;
      }
      await check.click();
      await p.getByText(/Feature 2 failed to rebuild/).waitFor();
      assert.equal(await publish.count(),0);
      await check.click();await publish.click();
      assert.equal(prompts.length,1);assert.equal(writes.length,0);
      accept=true;await publish.click();
      await p.getByText(/Check GitHub before retrying/).waitFor();
      assert.equal(writes.length,1);
      await open();await check.click();await publish.click();
      await p.getByText('Pull request opened',{exact:true}).waitFor();
      assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
      assert(checks.every(d=>d.mode===mode&&!d.confirm.public&&d.document===after));
      assert(writes.every(d=>d.mode===mode&&d.confirm.public&&d.document===after));
      assert.deepEqual(issues,[]);
      await ctx.close();
      console.log('PASS',mode,'failed check, cancel, dropped response, draft restored, explicit retry');
    }
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
