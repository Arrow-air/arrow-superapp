// Shared CAD drafts kept on an Arrow account (GitDraft.ts, DraftList.vue), against a Supabase
// mocked in the browser: builds its own copy with fake env vars into a temp folder. No database,
// accounts, CAD engine or upstream calls; the account's table follows the rules of
// supabase/migrations/20261216120000_sa_cad_drafts.sql (owner-only, revision + 1, one per section).
// Signed out, drafts stay in this browser and nothing reaches the account. Signing in offers to
// move them; each moves once the account confirms it, and a different account draft of the same
// section waits for the person's choice. Signed in, two sections are kept at once, an outage
// keeps the text in this browser until the account is back, a stale tab can't overwrite the newer
// draft, another device sees the drafts, and signing out shows none.
//   node e2e/cad-drafts.cjs            (CAD_SHOTS=<folder> also saves 1440 and 390 px screenshots)
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const {spawnSync}=require('node:child_process');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const serve=require('serve-handler');
const {fixedPrices}=require('./price-mocks.cjs');

const SUPA='https://mock.supabase.test', project='caribou', repo='Arrow-air/project-caribou', base_sha='a'.repeat(40);
const route='/caribou/overview/cad';
const hashes={frame:'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286',
  'mounts-and-guides':'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106'};
const designOf=(name,extra=[])=>JSON.stringify({format:'solidcraft/93',name,params:[],
  features:[{id:1,type:'import',step:'',step_blob:'blobs/'+hashes[name]+'.step'},...extra]});
const edited=(name,n)=>designOf(name,[{id:2,name:'Edit '+n,type:'fillet'}]);
const record=(name,title,document)=>({version:1,project,repo,name,base_sha,before:designOf(name),document,title,body:'',summary:true,
  saved_at:Date.now(),revision:'r-'+name});
const USER={id:'11111111-1111-4111-8111-111111111111',email:'maya@example.invalid',aud:'authenticated',role:'authenticated',
  app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-12-01T00:00:00Z'};
const token=()=>'h.'+Buffer.from(JSON.stringify({sub:USER.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.s';
const session=()=>({access_token:token(),refresh_token:'r',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:USER});
const CORS={'access-control-allow-origin':'*'};

// sa_cad_drafts behind PostgREST: who asks comes from the bearer token; row security shows them
// only their rows; an update must set the revision it read plus one (else 40001, sent as HTTP 500).
const db={rows:[],calls:[],down:false};
let clock=Date.now();
function table(r){
  const q=r.request(), u=new URL(q.url()), method=q.method();
  const claims=(()=>{try{return JSON.parse(Buffer.from((q.headers().authorization||'').split('.')[1]||'','base64url').toString());}catch{return {};}})();
  const user=claims.sub||null;
  const filters=[...u.searchParams].filter(([k])=>!['select','order','limit','columns'].includes(k)).map(([k,v])=>[k,v.replace(/^eq\./,'')]);
  const body=q.postData()?JSON.parse(q.postData()):null;
  db.calls.push({method,user,filters,body});
  const answer=(status,json)=>r.fulfill({status,headers:CORS,json});
  if(!user)return answer(401,{code:'42501',message:'permission denied for table sa_cad_drafts'});
  if(db.down)return answer(503,{code:'',message:'unavailable'});
  const columns=(u.searchParams.get('select')||'*').split(',');
  const pick=row=>columns[0]==='*'?row:Object.fromEntries(columns.map(c=>[c,row[c]]));
  const mine=row=>row.user_id===user, match=row=>mine(row)&&filters.every(([k,v])=>String(row[k])===v);
  const hit=db.rows.filter(match);
  if(method==='GET')return answer(200,hit.sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).map(pick));
  if(method==='POST'){
    const row={...(Array.isArray(body)?body[0]:body),user_id:user,revision:1,updated_at:new Date(++clock).toISOString()};
    if(db.rows.some(x=>mine(x)&&x.project===row.project&&x.name===row.name))
      return answer(409,{code:'23505',message:'duplicate key value violates unique constraint "sa_cad_drafts_one_per_section"'});
    db.rows.push(row);
    return answer(201,[pick(row)]);
  }
  if(method==='PATCH'){
    if(hit.some(x=>body.revision!==x.revision+1))return answer(500,{code:'40001',message:'This draft changed since it was read.'});
    for(const x of hit)Object.assign(x,body,{updated_at:new Date(++clock).toISOString()});
    return answer(200,hit.map(pick));
  }
  if(method==='DELETE'){
    for(const x of hit)db.rows.splice(db.rows.indexOf(x),1);
    return answer(200,hit.map(pick));
  }
  return answer(405,{});
}
async function stubs(ctx,site){
  await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url());
    if(u.origin===SUPA){
      if(u.pathname==='/auth/v1/token')return r.fulfill({headers:CORS,json:session()});
      if(u.pathname==='/auth/v1/user')return r.fulfill({headers:CORS,json:USER});
      if(u.pathname==='/auth/v1/logout')return r.fulfill({status:204,headers:CORS,body:''});
      if(u.pathname==='/rest/v1/sa_cad_drafts')return table(r);
      if(u.pathname==='/rest/v1/rpc/sa_join')return r.fulfill({headers:CORS,json:{user_id:USER.id,display_name:'maya',avatar_url:null,github:null,role:'member'}});
      if(u.pathname.startsWith('/rest/v1/rpc/'))return r.fulfill({headers:CORS,json:null});
      if(u.pathname.startsWith('/rest/v1/'))return r.fulfill({headers:CORS,json:[]});
      return r.fulfill({headers:CORS,json:{}});
    }
    if(u.origin!==site)return r.abort();
    if(!u.pathname.startsWith('/api/cad/github/'))return r.continue();
    const args=q.postDataJSON()||{};
    switch(u.pathname.split('/').pop()){
      case 'session':return r.fulfill({json:{configured:false,login:null}});
      case 'list':return r.fulfill({json:{repo,base_sha,pulls:[],designs:Object.keys(hashes).map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
      case 'read':return r.fulfill({json:{sha:base_sha,document:designOf(args.name)}});
      default:return r.abort();
    }
  });
}
const idb=(p,op,arg)=>p.evaluate(([op,arg])=>new Promise((ok,fail)=>{
  const open=indexedDB.open('arrow-cad-github',1);
  open.onerror=()=>fail(open.error);
  open.onsuccess=()=>{
    const tx=open.result.transaction('drafts',op==='keys'?'readonly':'readwrite'), store=tx.objectStore('drafts');
    let result;
    if(op==='put')for(const [key,value] of arg)store.put(value,key);
    if(op==='keys'){const k=store.getAllKeys();k.onsuccess=()=>{result=k.result;};}
    if(op==='get'){const g=store.get(arg);g.onsuccess=()=>{result=g.result;};}
    tx.oncomplete=()=>{open.result.close();ok(result);};
    tx.onabort=()=>fail(tx.error);
  };
}),[op,arg]);
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function until(ok,what){
  for(let i=0;i<200&&!(await ok());i++)await new Promise(r=>setTimeout(r,25));
  assert(await ok(),what);
}

async function run(){
  const out=mkdtempSync(path.join(tmpdir(),'cad-drafts-'));
  const built=spawnSync(process.execPath,[path.join(__dirname,'..','node_modules','vite','bin','vite.js'),'build','--outDir',out,'--emptyOutDir','--logLevel','error'],
    {cwd:path.join(__dirname,'..'),stdio:'inherit',env:{...process.env,VITE_SUPABASE_URL:SUPA,VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock'}});
  assert.equal(built.status,0,'build failed');
  const server=createServer((req,res)=>serve(req,res,{public:out,directoryListing:false,rewrites:[{source:'**',destination:'/index.html'}]}))
    .listen(0,'127.0.0.1');
  await new Promise(ok=>server.once('listening',ok));
  const site='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome'});
  fixedPrices(browser);
  const shots=process.env.CAD_SHOTS;
  const issues=[];
  try{
    const ctx=await browser.newContext({viewport:{width:1440,height:900}});
    ctx.setDefaultTimeout(10000);
    await stubs(ctx,site);
    const open=async()=>{
      const p=await ctx.newPage();
      p.on('dialog',d=>d.accept());
      p.on('pageerror',e=>issues.push(e.message));
      await p.goto(site+'/#'+route,{waitUntil:'domcontentloaded'});
      await p.getByRole('heading',{name:'Working on Caribou PT1.5'}).or(p.getByLabel('Draft title')).first().waitFor();
      return p;
    };
    const a=await open();
    const list=p=>p.locator('section.drafts');
    const title=p=>p.getByLabel('Draft title');

    // Signed out: a draft from before (one per project) and a section draft, both in this browser.
    await idb(a,'put',[['caribou',record('mounts-and-guides','Old mounts',edited('mounts-and-guides',1))],
      ['caribou/frame',record('frame','Browser frame',edited('frame',1))]]);
    await a.reload({waitUntil:'domcontentloaded'});
    await list(a).getByText('Old mounts').waitFor();
    assert.equal(await list(a).getByText('Saved in this browser').count(),2);
    assert.deepEqual((await idb(a,'keys')).sort(),['caribou/frame','caribou/mounts-and-guides']);
    await list(a).getByText(/Sign in to keep your drafts on your Arrow account/).waitFor();
    await button(list(a),'Open Frame draft').click();
    await title(a).waitFor();
    assert.equal(await title(a).inputValue(),'Browser frame');
    await title(a).fill('Browser frame, wider');
    await until(async()=>(await idb(a,'get','caribou/frame'))?.title==='Browser frame, wider','saved in this browser');
    assert.equal(db.calls.length,0,'nothing reaches the account while signed out');
    console.log('PASS signed out: browser drafts, one per section, an old one moved under its section, nothing sent');

    // Signing in, with a different Mounts and guides draft already on the account (another device).
    db.rows.push({project,repo,name:'mounts-and-guides',base_sha,before:designOf('mounts-and-guides'),document:edited('mounts-and-guides',9),
      title:'Account mounts',body:'',summary:true,user_id:USER.id,revision:4,updated_at:new Date(++clock).toISOString()});
    await button(list(a),'Sign in').click();
    const dialog=a.getByRole('dialog');
    await button(dialog,'Use email and password instead').click();
    await dialog.getByLabel('Email').fill(USER.email);
    await dialog.getByLabel('Password').fill('a-test-password');
    await button(dialog,'Sign in').click();
    await button(list(a),'Move 2 drafts to your account').waitFor();
    await list(a).getByText('Account mounts').waitFor();
    await button(list(a),'Move 2 drafts to your account').click();
    await list(a).getByText('Moved 1 draft to your account.').waitFor();
    await list(a).getByText(/Mounts and guides has one draft on your account and a different one in this browser/).waitFor();
    // The open Frame draft moved with it; the clashing one stayed, nothing overwritten.
    await a.getByText('Saved to your account',{exact:false}).first().waitFor();
    assert.deepEqual(await idb(a,'keys'),['caribou/mounts-and-guides']);
    assert.equal(db.rows.find(x=>x.name==='frame').title,'Browser frame, wider');
    assert.equal(db.rows.find(x=>x.name==='mounts-and-guides').title,'Account mounts');
    assert(db.calls.every(c=>!c.body||!('user_id' in c.body)),'the owner comes from the session, never the client');
    const download=a.waitForEvent('download');
    await button(list(a),"Keep this browser's").click();
    assert.equal((await download).suggestedFilename(),'solidcraft-mounts-and-guides-from-account.json');
    await until(()=>db.rows.find(x=>x.name==='mounts-and-guides').title==='Old mounts','kept the browser copy');
    assert.equal(db.rows.find(x=>x.name==='mounts-and-guides').revision,5);
    await list(a).getByText(/has one draft on your account/).waitFor({state:'detached'});
    assert.deepEqual(await idb(a,'keys'),[]);
    if(shots){await a.screenshot({path:path.join(shots,'drafts-1440.png'),fullPage:true});}
    console.log('PASS sign-in: move 2 drafts, one confirmed and moved, a clash kept until chosen, the other copy downloaded');

    // Two sections on the account; an outage keeps the text here until the account is back.
    assert.equal(await list(a).getByText('Saved to your account').count(),2);
    await title(a).fill('Frame, account 1');
    await until(()=>db.rows.find(x=>x.name==='frame').title==='Frame, account 1','saved to the account');
    const patch=db.calls.findLast(c=>c.method==='PATCH');
    assert.equal(patch.body.revision,Number(patch.filters.find(([k])=>k==='revision')[1])+1,'an update names the revision it read, plus one');
    db.down=true;
    await title(a).fill('Frame, offline');
    await a.getByText(/Couldn't reach your Arrow account. Saved in this browser for now./).waitFor();
    await until(async()=>(await idb(a,'get','caribou/frame'))?.title==='Frame, offline','kept in this browser');
    assert.equal(db.rows.find(x=>x.name==='frame').title,'Frame, account 1');
    db.down=false;
    await title(a).fill('Frame, back online');
    await until(()=>db.rows.find(x=>x.name==='frame').title==='Frame, back online','back on the account');
    await a.getByText(/Couldn't reach your Arrow account/).waitFor({state:'detached'});
    assert.deepEqual(await idb(a,'keys'),[]);
    console.log('PASS signed in: two sections on the account, an outage kept in this browser, then back to the account');

    // A second tab saves a newer copy; the first can neither overwrite nor discard it.
    const b=await open();
    await button(list(b),'Open Frame draft').click();
    await title(b).fill('Frame from tab B');
    await until(()=>db.rows.find(x=>x.name==='frame').title==='Frame from tab B','tab B saved');
    await title(a).fill('Stale edit in tab A');
    await a.getByText(/Another tab or device changed or removed the saved draft/).waitFor();
    assert(await button(a,'Discard').isDisabled());
    assert(await button(a,'Download JSON').isEnabled());
    assert.equal(db.rows.find(x=>x.name==='frame').title,'Frame from tab B');
    const reloaded=a.waitForEvent('load');
    await button(a,'Reopen saved draft').click();
    await reloaded;
    await title(a).waitFor();
    assert.equal(await title(a).inputValue(),'Frame from tab B');
    await b.close();
    console.log('PASS stale tab: the newer account draft is kept, the conflict shown, reopening shows it');

    // Another device signed in to the same account sees both drafts.
    const other=await browser.newContext({viewport:{width:390,height:844}});
    await stubs(other,site);
    await other.addInitScript(s=>{try{localStorage.setItem('sb-mock-auth-token',s);}catch{/* about:blank */}},JSON.stringify(session()));
    const phone=await other.newPage();
    phone.on('pageerror',e=>issues.push(e.message));
    await phone.goto(site+'/#'+route,{waitUntil:'domcontentloaded'});
    await list(phone).getByText('Frame from tab B').waitFor();
    await list(phone).getByText('Old mounts').waitFor();
    assert.equal(await list(phone).getByText('Saved to your account').count(),2);
    assert(await list(phone).evaluate(el=>el.scrollWidth<=el.clientWidth),'the list fits a phone');
    assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scrolling on a phone');
    if(shots)await phone.screenshot({path:path.join(shots,'drafts-390.png'),fullPage:true});
    await other.close();
    console.log('PASS another device: both account drafts listed, and the list fits 390 px');

    // Signing out leaves the drafts on the account and shows none of them.
    await a.getByRole('button',{name:/^Open wallet for/}).click();
    await a.locator('[data-sign-out]').click();
    await title(a).waitFor({state:'detached'});
    await a.getByRole('heading',{name:'Working on Caribou PT1.5'}).waitFor();
    assert.equal(await a.getByText('Saved to your account').count(),0);
    assert.equal(await list(a).count(),0);
    assert.equal(db.rows.length,2);
    assert.deepEqual(issues,[]);
    console.log('PASS sign-out: account drafts stay on the account and none are shown');
  }finally{
    await browser.close();
    server.closeAllConnections();server.close();
    rmSync(out,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
