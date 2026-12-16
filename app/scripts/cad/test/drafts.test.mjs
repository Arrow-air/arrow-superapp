// Shared CAD drafts (GitDraft.ts): which store a draft goes to, stale-copy conflicts on the
// server revision, falling back to this browser when the account can't take a draft, and moving
// browser drafts to the account. The account is a fake supabase-js client that keeps the rules of
// 20261216120000_sa_cad_drafts.sql; this browser is an in-memory store with IndexedDB's rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AccountError, CadDrafts, DraftConflict, accountStore, draftToReopen} from '../../../src/modules/cad/GitDraft.ts';

const base_sha='a'.repeat(40);
const draft=(name,document='{"format":"solidcraft/93","features":[{"id":2}]}',extra={})=>({project:'caribou',repo:'Arrow-air/project-caribou',
  name,base_sha,before:'{"format":"solidcraft/93","features":[]}',document,title:'Update '+name,body:'',summary:true,...extra});

// The table as PostgREST serves it: each client is one signed-in person (or none); row security
// shows them only their own rows; the server sets revisions and refuses stale ones with 40001.
function fakeSupabase(){
  const server={rows:[],offline:false,fail:null,calls:[]};
  let clock=Date.parse('2026-12-16T12:00:00Z');
  const bytes=s=>s==null?0:Buffer.byteLength(s);
  const err=(code,status,message='')=>({data:null,error:{code,message},status});
  const pick=(row,columns)=>Object.fromEntries(columns.split(',').map(c=>[c,row[c]]));
  function run(user,q){
    server.calls.push({user,op:q.op,body:q.body,filters:q.filters});
    if(server.offline)return err('',0,'TypeError: Failed to fetch');
    if(server.fail){const f=server.fail;server.fail=null;return err(f.code,f.status,f.message);}
    if(!user)return err('42501',401,'permission denied for table sa_cad_drafts');
    const mine=r=>r.user_id===user, matches=r=>mine(r)&&q.filters.every(([c,v])=>r[c]===v);
    const tooBig=r=>bytes(r.document)>2097152||bytes(r.before)>2097152;
    if(q.op==='insert'){
      const row={...q.body,user_id:user,revision:1,updated_at:new Date(++clock).toISOString()};
      if(server.rows.some(r=>mine(r)&&r.project===row.project&&r.name===row.name))
        return err('23505',409,'duplicate key value violates unique constraint "sa_cad_drafts_one_per_section"');
      if(server.rows.filter(mine).length>=20)return err('54000',500,'Your account already keeps 20 drafts.');
      if(tooBig(row))return err('23514',400,'new row for relation "sa_cad_drafts" violates check constraint "sa_cad_drafts_document_size"');
      server.rows.push(row);
      return {data:[pick(row,q.returning)],error:null,status:201};
    }
    const hit=server.rows.filter(matches);
    if(q.op==='update'){
      for(const r of hit){
        if({...r,...q.body}.revision!==r.revision+1)return err('40001',500,'This draft changed since it was read.');
        if(tooBig({...r,...q.body}))return err('23514',400,'violates check constraint "sa_cad_drafts_document_size"');
      }
      for(const r of hit)Object.assign(r,q.body,{updated_at:new Date(++clock).toISOString()});
      return {data:hit.map(r=>pick(r,q.returning)),error:null,status:200};
    }
    if(q.op==='delete'){
      for(const r of hit)server.rows.splice(server.rows.indexOf(r),1);
      return {data:hit.map(r=>pick(r,q.returning)),error:null,status:200};
    }
    hit.sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
    if(q.maybe)return {data:hit[0]?pick(hit[0],q.columns):null,error:null,status:200};
    return {data:hit.map(r=>pick(r,q.columns)),error:null,status:200};
  }
  const client=user=>({from(table){
    assert.equal(table,'sa_cad_drafts');
    const q={op:'select',filters:[]};
    const b={
      select(columns){if(q.op==='select')q.columns=columns;else q.returning=columns;return b;},
      insert(body){q.op='insert';q.body=body;return b;},
      update(body){q.op='update';q.body=body;return b;},
      delete(){q.op='delete';return b;},
      eq(column,value){q.filters.push([column,value]);return b;},
      order(){return b;},
      abortSignal(signal){assert(signal instanceof AbortSignal);return b;},
      maybeSingle(){q.maybe=true;return b;},
      then(ok,fail){return Promise.resolve().then(()=>run(user,q)).then(ok,fail);},
    };
    return b;
  }});
  return {server,client};
}
// This browser, with IndexedDB's rules: one record per key, written only over the revision read.
function memoryBrowser(){
  const records=new Map();
  let n=0, broken=false;
  const listed=(key,r)=>({key,where:'browser',project:r.project,name:r.name,title:r.title,revision:r.revision,saved_at:r.saved_at,
    ...(r.account_revision!==undefined?{account_revision:r.account_revision}:{})});
  const check=()=>{if(broken)throw Error('no storage');};
  return {
    records,break(){broken=true;},where:'browser',
    async list(project){check();return [...records].filter(([,r])=>r.project===project).map(([k,r])=>listed(k,r)).sort((a,b)=>b.saved_at-a.saved_at);},
    async load(key){check();const r=records.get(key);return r?{...r,...listed(key,r)}:null;},
    async revisionOf(key){check();return records.get(key)?.revision??null;},
    async save(data,expected,key=data.project+'/'+data.name){
      check();
      const current=records.get(key);
      if(expected===null?current:!expected||current?.revision!==expected)throw new DraftConflict();
      const r={...data,revision:'b'+(++n),saved_at:Date.now()+n};
      records.set(key,r);
      return listed(key,r);
    },
    async remove(key,expected){check();if(!expected||records.get(key)?.revision!==expected)throw new DraftConflict();records.delete(key);},
  };
}
function setup(user='u1'){
  const {server,client}=fakeSupabase(), browser=memoryBrowser();
  const page=new CadDrafts(browser);
  page.account=user?accountStore(client(user)):null;
  // Signing in later, as u1 unless said otherwise.
  return {server,client,browser,page,account:(who=user??'u1')=>accountStore(client(who))};
}
const names=list=>list.map(d=>d.where+':'+d.name);

test('drafts: signed out they stay in this browser; signed in they go to the account, one per section',async()=>{
  const {server,browser,page,account}=setup(null);
  assert.deepEqual(await page.add(draft('frame')),{where:'browser',saved_at:(await browser.load('caribou/frame')).saved_at,note:''});
  assert.equal(server.calls.length,0);
  page.account=account();page.close();
  const saved=await page.add(draft('mounts-and-guides'));
  assert.equal(saved.where,'account');assert.equal(saved.note,'');
  page.close();
  assert.equal((await page.add(draft('landing-gear'))).where,'account');
  assert.equal(page.open.revision,'1');
  const {drafts,accountError,browserError}=await page.list('caribou');
  assert.deepEqual(names(drafts).sort(),['account:landing-gear','account:mounts-and-guides','browser:frame']);
  assert.equal(accountError+browserError,'');
  // Only the design JSON and its fields reach the account: no owner, revision or extra fields.
  const insert=server.calls.find(c=>c.op==='insert');
  assert.deepEqual(Object.keys(insert.body).sort(),['base_sha','before','body','document','name','project','repo','summary','title']);
  await assert.rejects(page.add(draft('landing-gear')),/already has a draft of this section/);
  // Signed out again: the account's drafts aren't listed, and nothing was moved or removed.
  page.account=null;
  assert.deepEqual(names((await page.list('caribou')).drafts),['browser:frame']);
  assert.equal(server.rows.length,2);
});

test('drafts: the account keeps the revision; a stale tab or device can neither overwrite nor discard',async()=>{
  const {server,browser,client}=setup();
  const tabA=new CadDrafts(browser), tabB=new CadDrafts(browser);
  tabA.account=accountStore(client('u1'));tabB.account=accountStore(client('u1'));
  await tabA.add(draft('frame'));
  await tabB.load((await tabB.list('caribou')).drafts[0]);
  await tabA.save(draft('frame','{"v":2}'));
  assert.equal(tabA.open.revision,'2');
  const update=server.calls.findLast(c=>c.op==='update');
  assert.equal(update.body.revision,2);assert.deepEqual(update.filters,[['project','caribou'],['name','frame'],['revision',1]]);
  assert.equal(await tabB.current(),false);
  await assert.rejects(tabB.save(draft('frame','{"stale":true}')),DraftConflict);
  await assert.rejects(tabB.drop(),DraftConflict);
  assert.equal(server.rows[0].document,'{"v":2}');assert.equal(server.rows[0].revision,2);
  assert.equal(await tabA.current(),true);
  // The server's own refusal (40001, which PostgREST sends as HTTP 500) is a conflict too, not an outage.
  server.fail={code:'40001',status:500,message:'This draft changed since it was read.'};
  await assert.rejects(tabA.save(draft('frame','{"v":3}')),DraftConflict);
  assert.equal(browser.records.size,0);
  // Someone else's account sees none of it.
  const other=new CadDrafts(browser);other.account=accountStore(client('u2'));
  assert.deepEqual((await other.list('caribou')).drafts,[]);
  await tabA.drop();
  assert.equal(server.rows.length,0);
});

test('drafts: an unreachable account keeps the text in this browser, and the next save puts it back',async()=>{
  const {server,browser,page}=setup();
  await page.add(draft('frame','{"v":1}'));
  server.offline=true;
  const away=await page.save(draft('frame','{"v":2}'));
  assert.equal(away.where,'browser');
  assert.match(away.note,/Couldn't reach your Arrow account. Saved in this browser for now/);
  assert.equal((await browser.load('caribou/frame')).account_revision,'1');
  assert.equal((await page.save(draft('frame','{"v":3}'))).where,'browser');
  assert.equal((await browser.load('caribou/frame')).document,'{"v":3}');
  assert.equal(server.rows[0].document,'{"v":1}');
  server.offline=false;
  const back=await page.save(draft('frame','{"v":4}'));
  assert.deepEqual([back.where,back.note,page.open.revision],['account','','2']);
  assert.equal(server.rows[0].document,'{"v":4}');
  assert.equal(browser.records.size,0);
  // A new draft while it's unreachable: kept here, then created on the account.
  page.close();server.offline=true;
  assert.equal((await page.add(draft('mounts-and-guides'))).where,'browser');
  assert.equal((await browser.load('caribou/mounts-and-guides')).account_revision,null);
  server.offline=false;
  assert.equal((await page.save(draft('mounts-and-guides','{"v":2}'))).where,'account');
  assert.deepEqual(server.rows.map(r=>[r.name,r.revision]),[['frame',2],['mounts-and-guides',1]]);
  assert.equal(browser.records.size,0);
});

test('drafts: refused by the account (too large, 20 kept) or signed out: kept in this browser, saying why',async()=>{
  const {server,browser,page}=setup();
  const big='x'.repeat(2097153);
  const large=await page.add(draft('frame',big));
  assert.equal(large.where,'browser');
  assert.match(large.note,/larger than 2 MiB.*Saved in this browser instead/);
  assert.equal((await browser.load('caribou/frame')).document.length,big.length);
  page.close();
  for(let i=1;i<=20;i++)server.rows.push({...draft('s-'+i),project:'longshot',repo:'Arrow-air/project-longshot',user_id:'u1',revision:1,updated_at:'2026-12-01T00:00:00Z'});
  const full=await page.add(draft('mounts-and-guides'));
  assert.equal(full.where,'browser');assert.match(full.note,/already keeps 20 drafts/);
  // Signed out with an account draft open: the unsaved text stays here.
  server.rows.length=0;browser.records.clear();page.close();
  await page.add(draft('frame','{"v":1}'));
  page.account=null;
  const rescued=await page.rescue(draft('frame','{"v":2}'));
  assert.equal(rescued.where,'browser');assert.match(rescued.note,/Signed out before this draft reached your account/);
  assert.equal((await browser.load('caribou/frame')).document,'{"v":2}');
  assert.equal(server.rows[0].document,'{"v":1}');
  // Neither store working: the error says so and nothing claims to be saved.
  const broken=setup();broken.server.offline=true;broken.browser.break();
  await assert.rejects(broken.page.add(draft('frame')),/Cannot save in this browser/);
  assert.equal(broken.page.open,null);
  const listing=await broken.page.list('caribou');
  assert.deepEqual(listing.drafts,[]);
  assert.match(listing.accountError,/Couldn't reach your Arrow account/);assert.match(listing.browserError,/Browser storage unavailable/);
});

test('drafts: moving to the account confirms each, never overwrites a different draft, and stops when offline',async()=>{
  const {server,browser,page,account}=setup(null);
  for(const name of ['frame','mounts-and-guides','landing-gear'])await browser.save(draft(name,'{"here":"'+name+'"}'),null);
  page.account=account();
  // The account already has a different landing-gear draft (another device).
  server.rows.push({...draft('landing-gear','{"there":true}'),user_id:'u1',revision:4,updated_at:'2026-12-16T11:00:00Z'});
  await page.load((await page.list('caribou')).drafts.find(d=>d.name==='frame'&&d.where==='browser'));
  const moved=await page.move('caribou');
  assert.deepEqual([moved.moved,moved.left,moved.clashes.map(c=>c.name)],[2,0,['landing-gear']]);
  assert.deepEqual(server.rows.map(r=>[r.name,r.document]).sort(),[['frame','{"here":"frame"}'],['landing-gear','{"there":true}'],
    ['mounts-and-guides','{"here":"mounts-and-guides"}']]);
  assert.deepEqual([...browser.records.keys()],['caribou/landing-gear']);
  // The open draft moved with it.
  assert.deepEqual([page.open.where,page.open.revision],['account','1']);
  // Keep this browser's: the account copy is replaced and this one leaves; the other is offered for download first.
  const [clash]=moved.clashes;
  assert.equal((await page.otherOf(clash,'browser')).document,'{"there":true}');
  await page.keep(clash,'browser');
  assert.equal(server.rows.find(r=>r.name==='landing-gear').document,'{"here":"landing-gear"}');
  assert.equal(server.rows.find(r=>r.name==='landing-gear').revision,5);
  assert.equal(browser.records.size,0);
  // Keep the account's: this browser's copy goes; a copy changed since can't be discarded blind.
  await browser.save(draft('frame','{"newer":"here"}'),null);
  const second=await page.move('caribou');
  assert.deepEqual(second.clashes.map(c=>c.name),['frame']);
  await browser.save(draft('frame','{"newest":"here"}'),browser.records.get('caribou/frame').revision);
  await assert.rejects(page.keep(second.clashes[0],'account'),DraftConflict);
  const third=await page.move('caribou');
  assert.equal((await page.otherOf(third.clashes[0],'account')).document,'{"newest":"here"}');
  await page.keep(third.clashes[0],'account');
  assert.equal(browser.records.size,0);assert.equal(server.rows.find(r=>r.name==='frame').document,'{"here":"frame"}');
  // The connection drops after the first draft: that one moved, the other two stay here untouched.
  for(const name of ['a-1','a-2','a-3'])await browser.save(draft(name),null);
  const later=fakeSupabase();
  let inserts=0;
  page.account=accountStore({from:t=>{
    const q=later.client('u1').from(t), insert=q.insert;
    q.insert=body=>{if(++inserts>1)later.server.offline=true;return insert(body);};
    return q;
  }});
  const partial=await page.move('caribou');
  assert.deepEqual([partial.moved,partial.left],[1,2]);
  assert.match(partial.note,/Couldn't reach your Arrow account/);
  assert.equal(later.server.rows.length,1);
  assert.equal(browser.records.size,2);
  assert(!browser.records.has('caribou/'+later.server.rows[0].name));
});

test('drafts: a browser copy that continues an unchanged account draft moves without a clash; a changed one clashes',async()=>{
  const {server,browser,page}=setup();
  await page.add(draft('frame','{"v":1}'));
  server.offline=true;
  await page.save(draft('frame','{"v":2}'));
  page.close();server.offline=false;
  // A reload later: the copy kept here moves onto the account copy it continues.
  const moved=await page.move('caribou');
  assert.deepEqual([moved.moved,moved.clashes.length],[1,0]);
  assert.deepEqual([server.rows[0].document,server.rows[0].revision],['{"v":2}',2]);
  // Meanwhile changed on another device: a clash, and the account copy is untouched.
  await page.load((await page.list('caribou')).drafts[0]);
  server.offline=true;
  await page.save(draft('frame','{"mine":true}'));
  server.offline=false;
  server.rows[0].revision=3;server.rows[0].document='{"elsewhere":true}';
  const saved=await page.save(draft('frame','{"mine":2}'));
  assert.equal(saved.where,'browser');
  assert.match(saved.note,/different version of this draft/);
  assert.equal(server.rows[0].document,'{"elsewhere":true}');
  const clash=await page.move('caribou');
  assert.deepEqual([clash.moved,clash.clashes.map(c=>[c.name,c.account.revision])],[0,[['frame','3']]]);
});

test('drafts: settling a clash while one of its copies is open says which copy the page holds now',async()=>{
  const {server,browser,page}=setup();
  const clash=async()=>{
    server.rows.length=0;browser.records.clear();page.close();
    server.rows.push({...draft('frame','{"there":true}'),user_id:'u1',revision:1,updated_at:'2026-12-16T11:00:00Z'});
    await browser.save(draft('frame','{"here":true}'),null);
    return (await page.move('caribou')).clashes[0];
  };
  const listed=async where=>(await page.list('caribou')).drafts.find(d=>d.where===where);
  // The browser copy open, kept: it carries on as the account draft.
  let c=await clash();
  await page.load(await listed('browser'));
  await page.keep(c,'browser');
  assert.deepEqual([page.open.where,page.open.revision,server.rows[0].document],['account','2','{"here":true}']);
  // The account copy open, the browser's kept: the open copy was replaced, so nothing is open.
  c=await clash();
  await page.load(await listed('account'));
  await page.keep(c,'browser');
  assert.equal(page.open,null);
  assert.equal(server.rows[0].document,'{"here":true}');
  // The browser copy open, the account's kept: it's gone, so nothing is open.
  c=await clash();
  await page.load(await listed('browser'));
  await page.keep(c,'account');
  assert.equal(page.open,null);
  assert.deepEqual([browser.records.size,server.rows[0].document],[0,'{"there":true}']);
  // The account copy open, kept: still open as it was.
  c=await clash();
  await page.load(await listed('account'));
  await page.keep(c,'account');
  assert.deepEqual([page.open.where,page.open.revision],['account','1']);
});

test('drafts: the server error codes map to conflicts, refusals and outages',async()=>{
  const {server,client}=setup();
  const store=accountStore(client('u1'));
  await store.save(draft('frame'),null);
  const cases=[[{code:'40001',status:500},DraftConflict],[{code:'23505',status:409},DraftConflict],
    [{code:'54000',status:500},'full'],[{code:'23514',status:400,message:'violates check constraint "sa_cad_drafts_before_size"'},'too-large'],
    [{code:'23514',status:400,message:'violates check constraint "sa_cad_drafts_name"'},'refused'],
    [{code:'PGRST205',status:404,message:'Could not find the table'},'offline'],[{code:'42501',status:401},'offline'],
    [{code:'',status:503},'offline']];
  for(const [fail,expected] of cases){
    server.fail=fail;
    const e=await store.save(draft('frame'),'1').then(()=>null,e=>e);
    if(expected===DraftConflict)assert(e instanceof DraftConflict,fail.code);
    else {assert(e instanceof AccountError,fail.code);assert.equal(e.reason,expected,fail.code);}
  }
  server.offline=true;
  await assert.rejects(store.list('caribou'),e=>e instanceof AccountError&&e.reason==='offline');
  // A browser revision (or anything else) never reaches the server as an account revision.
  server.offline=false;
  await assert.rejects(store.save(draft('frame'),'b1'),DraftConflict);
  await assert.rejects(store.remove('caribou/frame','b1'),DraftConflict);
  // A thrown fetch (not a PostgREST answer) is an outage too.
  const throwing=accountStore({from:()=>({select:()=>({eq:()=>({order:()=>({abortSignal:()=>Promise.reject(Error('boom'))})})})})});
  await assert.rejects(throwing.list('caribou'),e=>e instanceof AccountError&&e.reason==='offline');
});

test('drafts: a page reopens the draft this tab had open, else the only one',()=>{
  const d=(where,name)=>({key:'caribou/'+name,where,name,project:'caribou',title:'',revision:'1',saved_at:0});
  const two=[d('account','frame'),d('browser','frame'),d('browser','mounts-and-guides')];
  assert.equal(draftToReopen([d('browser','frame')],undefined).name,'frame');
  assert.equal(draftToReopen(two,undefined),undefined);
  assert.equal(draftToReopen(two,null),undefined);
  assert.equal(draftToReopen([d('browser','frame')],null),undefined);
  assert.deepEqual(draftToReopen(two,{where:'browser',name:'frame'}),two[1]);
  // Moved to the account in another tab: the same section, wherever it's kept now.
  assert.deepEqual(draftToReopen([d('account','mounts-and-guides')],{where:'browser',name:'mounts-and-guides'}).where,'account');
  assert.equal(draftToReopen(two,{where:'account',name:'landing-gear'}),undefined);
});
