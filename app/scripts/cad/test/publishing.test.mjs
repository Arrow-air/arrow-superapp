import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {publisher,installationGrants,arrowIdentity,configuredPublisher} from '../publishing.mjs';
const source=899092559,managed=1498783466, org=95196043;
const base='a'.repeat(40),head='b'.repeat(40),tree='c'.repeat(40),blob='d'.repeat(40);
const root='/repos/Arrow-air/project-quiver', file='cad/solidcraft/plate.json';
const current={id:23,login:'dev',token:'user'};
const sample=JSON.stringify({format:'solidcraft/92',params:[{name:'width',expr:'96 mm'}],features:[]});
const doc=sample;
function fixture(bot=true,over={}){
  const project=over.caribou?'caribou':'quiver', name=over.caribou?'frame':'plate';
  const root='/repos/Arrow-air/project-'+project, file='cad/solidcraft/'+name+'.json';
  const source=over.caribou?1196226257:899092559, managed=over.caribou?1498818175:1498783466;
  const doc=over.caribou?JSON.stringify({ ...JSON.parse(sample),features:[{
    type:'import',id:114,file:'01_Frame.step',step:'',step_blob:'blobs/'+'4'.repeat(64)+'.step'
  }] }):sample;
  const writes=[],calls=[];
  const owner=bot?'Arrow-air':'dev', repo=(bot?'Arrow-air/cad-submissions-':'dev/project-')+project;
  const id=bot?managed:42, fork='/repos/'+repo;
  const target={id,full_name:repo,owner:{id:bot?org:23,login:owner},parent:{full_name:root.slice(7),id:source},fork:true,private:false};
  let branch,opened,pr;
  const gh=async (u,o)=>{
    const url=new URL(u),path=url.pathname;
    assert.equal(url.origin,'https://api.github.com');
    const token=o.headers.Authorization;
    calls.push({path,token}); const body=o.body&&JSON.parse(o.body);
    if(body)writes.push({path,token,body});
    const ok=x=>Response.json(x),miss=()=>new Response(null,{status:404});
    if(path==='/user')return ok({login:'dev',id:23});
    if(path==='/user/installations')return ok({installations:over.noInstall?[]:[{id:7,account:{type:'User',id:23},app_id:6240131,repository_selection:'selected',permissions:{contents:'write'}}]});
    if(path==='/user/installations/7/repositories')return ok({repositories:over.unselected?[]:[target]});
    if(bot&&path==='/repos/dev/project-'+project)return miss();
    if(path===fork)return over.missing?miss():ok({...target,...over.target});
    if(path===root+'/git/ref/heads/main')return ok({object:{sha:over.moved?tree:base}});
    if(path===root+'/git/commits/'+base)return ok({tree:{sha:tree}});
    if(path===root+'/git/trees/'+base||path===fork+'/git/trees/'+head)return ok({sha:tree,tree:[{path:file,type:'blob',mode:'100644',sha:blob,size:doc.length}]});
    if(path===root+'/git/blobs/'+blob)return new Response(doc.replace('96 mm','80 mm'));
    if(path===fork+'/git/blobs/'+blob)return new Response(over.corrupt?doc+' ':doc);
    if(path===fork+'/git/blobs')return ok({sha:blob});
    if(path===fork+'/git/trees')return ok({sha:tree});
    if(path===fork+'/git/commits')return ok({sha:head});
    if(path===fork+'/git/refs'){branch=body.ref.slice(11);return ok({ref:body.ref})}
    if(path.startsWith(fork+'/git/ref/heads/'))return branch?ok({object:{sha:head}}):miss();
    if(path===fork+'/commits/'+head)return ok({files:[{filename:file}],parents:[{sha:base}]});
    if(path===root+'/pulls'&&!body)return ok(opened?[pr]:[]);
    if(path===root+'/pulls'&&body){
      opened=true;pr={number:45,title:body.title,state:'open',base:{sha:base,ref:'main',repo:{id:source}},head:{sha:head,ref:branch,repo:{id:over.badHead?99:id}}};
      if(over.lost)throw Error('lost');
      return ok(pr);
    }
    throw Error('Unexpected API operation: '+path);
  };
  let accepted;
  const gate={check:async(id,a)=>{
    if(over.broken)throw Error('Rebuild failed');
    accepted=[id,a.base_sha,a.name,a.document];return {bodies:63};
  },receipt:(id,a)=>{
    if(JSON.stringify(accepted)!==JSON.stringify([id,a.base_sha,a.name,a.document]))throw Error('Check this draft');
  }};
  const pub=publisher({gate,pilot:over.pilot,grants:async(project,side,f)=>f(side),preview:!over.arrow,
    member:async()=>over.arrow?{id:'member:64',label:'Arrow member 64'}:null,fetchImpl:gh});
  const mode=bot?'managed':'personal';
  const args={project,document:doc,name,base_sha:base,body:'checked',title:'Widen',mode,
    confirm:{project,name,base,mode,public:true,repo,credit:bot?(over.arrow?'Arrow member 64':'GitHub @dev'):'dev'}};
  const hit=(d={},who=over.arrow?null:current,route='publish')=>pub({current:who,route,args:{...args,...d}});
  return {hit,calls,writes,args};
}
for (const bot of [true,false]){
  const mode=bot?'managed':'personal';
  test(mode+': only the pinned fork receives Git writes and one upstream PR; identical retry is safe',async()=>{
    const f=fixture(bot);
    const opts=await f.hit({},current,'publish-options');
    assert.equal(opts.managed,'ready');assert.equal(opts.personal.state,bot?'create':'ready');assert.equal(f.writes.length,0);
    f.calls.length=0;
    const result=await f.hit();
    assert.equal(result.number,45);assert.equal((await f.hit()).head_sha,head);
    assert.equal(f.writes.length,5);
    assert.deepEqual(f.writes.slice(0,-1).map(r=>r.path),['blobs','trees','commits','refs'].map(op=>'/repos/'+f.args.confirm.repo+'/git/'+op));
    assert.equal(f.writes[1].body.tree.length,1);assert.equal(f.writes[1].body.tree[0].path,file);
    assert.deepEqual(f.writes[2].body.parents,[base]);
    assert.match(f.writes[3].body.ref,/^refs\/heads\/cad\/plate-[0-9a-f]{16}$/);
    for(const c of f.calls)assert.equal(c.token,'Bearer '+(bot?(c.path.startsWith(root)?'source':'fork'):'user'));
    const pr=f.writes.at(-1);assert.equal(pr.path,root+'/pulls');assert.equal(pr.body.maintainer_can_modify,false);
    assert.equal(pr.body.head_repo,bot?'cad-submissions-quiver':undefined);
    assert.equal(pr.body.body.includes('GitHub @dev'),bot);
  });
  test(mode+': identity, destinations, projects, public consent and source revision are checked',async()=>{
    const f=fixture(bot);
    for (const d of [{confirm:null},{name:'../x'},{project:'caribou'},{project:'unknown'},{confirm:{...f.args.confirm,public:false}},
      {confirm:{...f.args.confirm,credit:'other'}},{confirm:{...f.args.confirm,repo:'other/fork'}}])
      await assert.rejects(f.hit(d));
    await assert.rejects(f.hit({},null));assert.equal(f.writes.length,0);
    for(const bad of [{target:{private:true}},{target:{id:1}},{target:{parent:{id:3}}},{target:{owner:{id:1,login:'dev'}}},{missing:true},{moved:true}]){
      const g=fixture(bot,bad);await assert.rejects(g.hit());assert.equal(g.writes.length,0);
    }
  });
  test(mode+': recover existing PR after lost result, never repeat writes',async()=>{
    const f=fixture(bot,{lost:true});await assert.rejects(f.hit(),/did not respond/);
    assert.equal((await f.hit()).number,45);assert.equal(f.writes.length,5);
  });
}
test('personal setup detects missing forks and missing installation; never creates or broadens access',async()=>{
  for(const [o,state] of [[{missing:true},'create'],[{noInstall:true},'install'],[{unselected:true},'install'],[{target:{private:true}},'conflict']]){
    const f=fixture(false,o);assert.equal((await f.hit({},current,'publish-options')).personal.state,state);
    await assert.rejects(f.hit());assert.equal(f.writes.length,0);
  }
});
test('managed: no GitHub account, independent Arrow identity and no acceptance of a forged name',async()=>{
  const f=fixture(true,{arrow:true});
  await f.hit({login:'fake',author:'fake',credit:'fake',branch:'main',repo:'evil/fork'});
  assert.match(f.writes.at(-1).body.body,/by Arrow member 64/);
  assert.equal(f.calls.some(r=>r.path.startsWith('/user')),false);
  const g=fixture(true,{corrupt:true});await assert.rejects(g.hit(),/different design/);
  assert.equal(g.writes.length,4);
  const h=fixture(true,{badHead:true});await assert.rejects(h.hit(),/different PR/);
});
test('workspace identity: require a verified user and membership, do not expose email or UUID',async()=>{
  const id='e3438a17-021c-4ab9-98ec-236fefd64ed3',token='Bearer '+'X'.repeat(55);
  let allow=false;
  const who=arrowIdentity('https://auth.example','public',async(url,o)=>{
    assert.equal(o.headers.Authorization,token);assert.equal(o.redirect,'error');
    return Response.json(url.endsWith('user')?{id,role:'authenticated',email:'not-public@example.org'}:allow?[{user_id:id}]:[]);
  });
  assert.equal(await who(),null);await assert.rejects(who(token));allow=true;
  const m=await who(token);assert.match(m.label,/^Arrow member [a-f0-9]{16}$/);
  assert(!JSON.stringify(m).includes(id));assert(!JSON.stringify(m).includes('@'));
  assert.equal(configuredPublisher({}),undefined);
});
test('separate installation grants: issue exact repo and permission, revoke even on failure',async()=>{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  let last,revoked=0;
  const grants=installationGrants(privateKey.export({type:'pkcs8',format:'pem'}),async(url,o)=>{
    if(o.method==='DELETE'){revoked++;return new Response(null,{status:204})}
    assert(url.endsWith('/app/installations/193428694/access_tokens'));
    last=JSON.parse(o.body);
    return Response.json({token:'narrow',permissions:last.permissions,repositories:[{id:last.repository_ids[0],private:false}]});
  });
  await grants('quiver','fork',async()=>{});assert.deepEqual(last,{repository_ids:[managed],permissions:{contents:'write'}});
  await assert.rejects(grants('longshot','source',async()=>{throw Error('stop')}));
  assert.deepEqual(last,{repository_ids:[1205681800],permissions:{contents:'read',pull_requests:'write'}});
  await grants('caribou','source',async()=>{});
  assert.deepEqual(last,{repository_ids:[1196226257],permissions:{contents:'read',pull_requests:'write'}});
  await grants('caribou','fork',async()=>{});
  assert.deepEqual(last,{repository_ids:[1498818175],permissions:{contents:'write'}});
  assert.equal(revoked,4);await assert.rejects(grants('unconfigured','source',async()=>{}));
});

for(const bot of [true,false]){
  test('Caribou '+(bot?'managed':'personal')+': keep the import, reject changed hashes and never write to main',async()=>{
    const f=fixture(bot,{caribou:true,arrow:bot});
    await assert.rejects(f.hit(),/Check this draft/);
    assert.equal(f.writes.length,0);
    const check=async(x,d={})=>x.hit({...d,confirm:{...x.args.confirm,public:false}},bot?null:current,'check');
    const broken=fixture(bot,{caribou:true,arrow:bot,broken:true});
    await assert.rejects(check(broken),/Rebuild failed/);
    await assert.rejects(broken.hit(),/Check this draft/);
    assert.equal(broken.writes.length,0);
    const outside=fixture(bot,{caribou:true,arrow:bot,pilot:new Set(['github:555'])});
    await assert.rejects(check(outside));
    await assert.rejects(outside.hit());
    assert.equal(outside.writes.length,0);
    assert.equal((await check(f)).bodies,63);
    assert.equal(f.writes.length,0);
    await assert.rejects(f.hit({document:f.args.document+' '}),/Check this draft/);
    await assert.rejects(f.hit({confirm:{...f.args.confirm,public:false}}),/confirm/);
    await assert.rejects(f.hit({document:f.args.document.replace('4'.repeat(64),'5'.repeat(64))}));
    await assert.rejects(f.hit({document:f.args.document.replace('"step":""','"step":"payload"')}));
    assert.equal(f.writes.length,0);
    const change=await f.hit();
    assert.equal(change.number,45);
    assert.equal(f.writes.at(-1).path,'/repos/Arrow-air/project-caribou/pulls');
    const fork=bot?'Arrow-air/cad-submissions-caribou':'dev/project-caribou';
    assert(f.writes.slice(0,-1).every(w=>w.path.startsWith('/repos/'+fork+'/git/')));
    assert.match(f.writes.find(w=>w.path.endsWith('/git/refs')).body.ref,/^refs\/heads\/cad\//);
  });
}
