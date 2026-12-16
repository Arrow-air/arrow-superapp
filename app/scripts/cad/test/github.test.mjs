import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {githubCad} from '../github.mjs';
import {GITHUB_TOOLS, githubClient} from '../github-tools.mjs';
import {githubGateway} from '../github-gateway.mjs';
import {pin} from '../solidcraft.mjs';

const repo='Arrow-air/project-quiver',root='/repos/'+repo,fork='/repos/alice/project-quiver';
const a='a'.repeat(40), b='b'.repeat(40), c='c'.repeat(40), d='d'.repeat(40), e='e'.repeat(40), f='f'.repeat(40);
const path='cad/solidcraft/plate.json';
const doc='{"format":"solidcraft/92","params":[],"features":[]}\n';
const oldDoc='{"format":"solidcraft/92","params":[{"name":"width","expr":"80 mm"}],"features":[]}\n';
const proposal={project:'quiver',name:'plate',document:doc,base_sha:a,title:'Add plate'};
const target={fork:true,private:false,parent:{full_name:repo},full_name:'alice/project-quiver',owner:{login:'alice'}};
const pr={number:7,title:proposal.title,changed_files:1,head:{sha:b,ref:'cad/plate'},base:{sha:e,ref:'main'}};
const respond=(data,status=200)=>new Response(typeof data==='string'?data:JSON.stringify(data),{status});
function fixture(opts={}) {
  const calls=[];
  let branch,opened=false,created=false,main=a;
  const fetchImpl=async (url,{method,headers,body,redirect})=>{
    assert.equal(redirect,'error');
    assert.equal(headers.Authorization,'Bearer test');
    assert(url.startsWith('https://api.github.com/'));
    const route=url.replace('https://api.github.com','');
    const data=body?JSON.parse(body):null;
    calls.push({method,route,data});
    if(route==='/user')return respond({login:'alice'});
    if(route===root+'/git/ref/heads/main')return respond({object:{sha:main}});
    if(route===root+'/git/commits/'+a)return respond({tree:{sha:c}});
    if(route===root+'/git/trees/'+a+'?recursive=1')return respond({
      tree:opts.modified?[{path,type:'blob',mode:'100644',size:oldDoc.length,sha:e}]:opts.tree||[],
      sha:c,truncated:!!opts.truncated});
    if(route===root+'/git/blobs/'+e)return respond(oldDoc);
    if([root,fork].some(x=>route===x+'/git/trees/'+b+'?recursive=1'))
      return respond({tree:[{path,type:'blob',mode:opts.mode||'100644',size:doc.length,sha:d}],sha:f});
    if([root,fork].some(x=>route===x+'/git/blobs/'+d)){
      assert.equal(headers.Accept,'application/vnd.github.raw+json');return respond(doc);
    }
    if(route===root+'/pulls?state=open&base=main&per_page=100')return respond([pr]);
    if(route===root+'/pulls/7')return respond({...pr,changed_files:opts.count||1});
    if(route===root+'/compare/'+e+'...'+b+'?per_page=1')return respond({files:[{filename:path,status:opts.modified?'modified':'added'}],merge_base_commit:{sha:a}});
    if(route===fork)return opts.noFork && !created ? respond({},404) : respond(opts.target||target);
    if(route===root+'/forks'){if(opts.forbidFork)return respond({},403);created=true;return respond(target,202)}
    if(route.startsWith(fork+'/git/ref/heads/cad/'))return branch?respond({object:{sha:b}}):respond({},404);
    if(route===fork+'/git/blobs')return respond({sha:d},201);
    if(route===fork+'/git/trees')return respond({sha:f},201);
    if(route===fork+'/git/commits')return respond({sha:b},201);
    if(route===fork+'/git/refs'){
      branch=data.ref;
      if(opts.advance)main=e;
      return respond({ref:branch},201);
    }
    if(route===fork+'/commits/'+b)return respond({parents:[{sha:a}],files:[{filename:path}]});
    if(route===root+'/pulls'){
      opened=true;
      if(opts.drop)throw Error('connection lost');
      return respond(pr,201);
    }
    if(route.startsWith(root+'/pulls?state=open&base=main&head='))return respond(opened?[pr]:[]);
    throw Error('Unexpected API call: '+route);
  };
  return {fetchImpl,client:githubCad({fetchImpl,token:'test'}),calls,writes:()=>calls.filter(x=>x.method==='POST')};
}

test('list, exact JSON read and pinned compare use commit ids, including merge base',async()=>{
  const {client}=fixture();
  assert.equal((await client.call('list',{project:'quiver'})).pulls[0].number,7);
  assert.equal((await client.call('read',{...proposal,sha:b})).document,doc);
  const p=await client.call('review',{project:'quiver',number:7});
  assert.equal(p.before,null);assert.equal(p.after,doc);assert.equal(p.base_sha,a);assert.equal(p.head_sha,b);
});
test('modified design is compared with the common ancestor, not the moving main tip',async()=>{
  const {client,writes}=fixture({modified:true});
  const r=await client.call('review',{project:'quiver',number:7});
  assert.equal(r.base_sha,a);assert.equal(r.before,oldDoc);assert.equal(r.after,doc);
  assert.equal(writes().length,0);
});
test('MCP edits reach the GitHub blob byte-for-byte with no change outside the parameter',async()=>{
  const {client,writes}=fixture({modified:true});
  const agent=githubClient(client,'test');
  const propose=GITHUB_TOOLS.find(t=>t.name==='cad_propose');
  const result=await propose.run(agent,{project:'quiver',name:'plate',base_sha:a,title:'Widen plate',
    edits:[{old_text:'80 mm',new_text:'96 mm'}]});
  const blob=writes().find(call=>call.route===fork+'/git/blobs');
  assert.equal(Buffer.from(blob.data.content,'base64').toString(),oldDoc.replace('80 mm','96 mm'));
  assert.equal(result.number,7);
  assert.equal(writes().filter(call=>call.route===root+'/pulls').length,1);
});
test('insufficient fork-creation permission offers manual setup without attempting any branch writes',async()=>{
  const {client,writes}=fixture({noFork:true,forbidFork:true});
  await assert.rejects(client.call('propose',proposal),/Create your public fork on GitHub/);
  assert.deepEqual(writes().map(w=>w.route),[root+'/forks']);
});
test('fork, preserve base tree, add a single file, create PR without writing upstream refs',async()=>{
  const {client,writes}=fixture({noFork:true});
  const result=await client.call('propose',proposal);
  assert.equal(result.url,'https://github.com/'+repo+'/pull/7');
  assert.deepEqual(writes().map(w=>w.route),[root+'/forks',fork+'/git/blobs',fork+'/git/trees',fork+'/git/commits',fork+'/git/refs',root+'/pulls']);
  assert.equal(Buffer.from(writes()[1].data.content,'base64').toString(),doc);
  assert.deepEqual(writes()[2].data,{base_tree:c,tree:[{path,mode:'100644',type:'blob',sha:d}]});
  assert.deepEqual(writes()[3].data.parents,[a]);
  assert.match(writes()[4].data.ref,/^refs\/heads\/cad\/plate-/);
  assert.equal(writes()[5].data.head,'alice:'+result.branch);
  assert.equal(writes()[5].data.base,'main');
});
test('stale base, nonfork, unexpected file types, incomplete tree and unrelated files fail closed',async()=>{
  for(const [opts,action,args] of [
    [{target:{...target,fork:false}},'propose',proposal],
    [{target:{...target,owner:{login:'bob'}}},'propose',proposal],
    [{},'propose',{...proposal,base_sha:e}],
    [{},'propose',{...proposal,confirmLogin:'different-user'}],
    [{tree:[{path:'cad',type:'blob',mode:'120000'}]},'propose',proposal],
    [{},'propose',{...proposal,name:'../outside'}],
    [{},'propose',{...proposal,project:'wrong'}],
    [{},'propose',{...proposal,document:'{}'}],
    [{truncated:true},'propose',proposal],
    [{mode:'120000'},'read',{...proposal,sha:b}],
    [{count:2},'review',{project:'quiver',number:7}]
  ]) {
    const {client,writes}=fixture(opts);
    await assert.rejects(client.call(action,args));assert.equal(writes().length,0);
  }
});
test('branch left intact when upstream advances during submit',async()=>{
  const {client,writes}=fixture({advance:true});
  await assert.rejects(client.call('propose',proposal),/Main has moved/);
  assert.equal(writes().at(-1).route,fork+'/git/refs');
});
test('retry after a lost PR response reuses the exact commit and open PR',async()=>{
  const {client,writes}=fixture({drop:true});
  await assert.rejects(client.call('propose',proposal),/did not respond/);
  const count=writes().length;
  assert.equal((await client.call('propose',proposal)).number,7);
  assert.equal(writes().length,count);
});
test('GitHub App OAuth state/PKCE bound to session, explicit publishing identity, disconnect',async()=>{
  const origin='https://app.example.test';
  const fake=fixture();let challenge;
  const gateway=githubGateway({origin,clientId:'app',secret:'server-test-only',fetchImpl:async(url,opts)=>{
    if(url==='https://github.com/login/oauth/access_token'){
      const fields=JSON.parse(opts.body);
      assert.equal(fields.client_secret,'server-test-only');
      assert.equal(createHash('sha256').update(fields.code_verifier).digest('base64url'),challenge);
      return respond({access_token:'test'});
    }
    return fake.fetchImpl(url,opts);
  }});
  const server=createServer(gateway).listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const url='http://127.0.0.1:'+server.address().port+'/api/cad/github/';
    let cookie='';
    const post=(path,args={},from=origin)=>fetch(url+path,{method:'POST',headers:{origin:from,cookie,'Content-Type':'application/json'},body:JSON.stringify(args)});
    assert.equal((await post('propose',proposal)).status,403);
    assert.equal((await post('connect',{},'https://other.invalid')).status,403);
    const start=await post('connect',{project:'quiver'});
    const header=start.headers.get('set-cookie');
    assert.match(header,/Secure; HttpOnly; SameSite=Lax/);
    cookie=header.split(';')[0];
    const login=new URL((await start.json()).url);
    challenge=login.searchParams.get('code_challenge');
    const callback=state=>fetch(url+'callback?state='+state+'&code=sample',{redirect:'manual',headers:{cookie}});
    assert.equal((await callback('bad')).status,403);
    const ok=await callback(login.searchParams.get('state'));
    assert.equal(ok.status,303);
    assert.equal((await callback(login.searchParams.get('state'))).status,403);
    cookie=ok.headers.get('set-cookie').split(';')[0];
    assert.deepEqual(await (await post('session')).json(),{configured:true,login:'alice'});
    assert.equal((await post('propose',{...proposal,confirmLogin:'bob'})).status,403);
    assert.equal((await post('propose',{...proposal,confirmLogin:'alice'})).status,200);
    await post('disconnect');
    assert.equal((await post('propose',{...proposal,confirmLogin:'alice'})).status,403);
  }finally{server.close()}
});

// ---- Caribou: one hash-referenced section per cad/solidcraft/<slug>.json ----
const crepo='Arrow-air/project-caribou',croot='/repos/'+crepo,cfork='/repos/alice/project-caribou';
const cpath='cad/solidcraft/frame.json';
const ref=(ch,ext)=>'blobs/'+ch.repeat(64)+'.'+ext;
const STEP=ref('1','step'),RECORDS=ref('2','records');
const EMPTY='blobs/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.step';
const I4=[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]];
const sectionDoc={format:'solidcraft/92',name:'01_Frame',units:'mm',next_id:9,params:[],features:[
  {id:4,type:'import',name:'01_Frame',file:'01_Frame.step',step:'',step_blob:STEP,suppressed:false,component:1,made_component:1,
    body_names:['Tube','Tube (2)'],components:[{name:'Tube',bodies:[0,1],items:[7],metadata:{part_number:'ST-TUBE-001'},transform:I4}],skip:[1]},
  {id:6,type:'import',name:'Battery',file:'detail.sc',step:'',step_blob:EMPTY,records:null,records_blob:RECORDS,
    link_faces:[['F3:face:0','F3:face:1']],suppressed:false,component:5,body_names:['reexpressed'],components:[{name:'detail',bodies:[0],items:[0],transform:I4}]},
  {id:8,type:'remove',name:'Remove1',bodies:['Tube (2)'],suppressed:false}],
  components:[{id:1,identification_color_index:0,name:'01_Frame',parent:0}],
  occurrences:[{id:2,component:1,grounded:true,name:'01_Frame:1',parent:0,transform:I4}],
  // Body-name maps: a body may be called "link" without being a design link.
  body_components:{Tube:1,link:1},body_offsets:{Tube:I4},materials:{Tube:'Steel'},file_materials:{Tube:'Steel'}};
const section=JSON.stringify(sectionDoc,null,1)+'\n';
const variant=fn=>{const v=structuredClone(sectionDoc);fn(v);return JSON.stringify(v,null,1)+'\n';};
const PARAM={old_text:'"params": []',new_text:'"params": [{"name": "clearance", "expr": "12 mm"}]'};
const widened=section.replace(PARAM.old_text,PARAM.new_text);
const caribouChange={project:'caribou',name:'frame',base_sha:a,title:'Frame clearance'};
function caribou({base=section,head=widened,missing=false,added=false,at=cpath,extra=[]}={}) {
  const calls=[];let branch=null;
  const dirs=at.split('/').slice(0,-1).map((_,i,p)=>({path:p.slice(0,i+1).join('/'),type:'tree',mode:'040000'}));
  const fetchImpl=async (url,{method,body,redirect})=>{
    assert.equal(redirect,'error');
    const route=url.replace('https://api.github.com',''),data=body?JSON.parse(body):null;
    calls.push({method,route,data});
    if(route==='/user')return respond({login:'alice'});
    if(route===croot+'/git/ref/heads/main')return respond({object:{sha:a}});
    if(route===croot+'/git/commits/'+a)return respond({tree:{sha:c}});
    if(route===croot+'/git/trees/'+a+'?recursive=1')
      return respond({sha:c,truncated:false,tree:[...dirs,...extra,...(missing?[]:[{path:at,type:'blob',mode:'100644',size:Buffer.byteLength(base),sha:e}])]});
    if(route===croot+'/git/blobs/'+e)return respond(base);
    if([croot,cfork].some(x=>route===x+'/git/trees/'+b+'?recursive=1'))
      return respond({sha:f,truncated:false,tree:[...dirs,{path:at,type:'blob',mode:'100644',size:Buffer.byteLength(head),sha:d}]});
    if([croot,cfork].some(x=>route===x+'/git/blobs/'+d))return respond(head);
    const open={number:9,title:'Frame clearance',changed_files:1,head:{sha:b,ref:'cad/frame-0123456789abcdef'},base:{sha:a,ref:'main'}};
    if(route===croot+'/pulls?state=open&base=main&per_page=100')return respond([open]);
    if(route===croot+'/pulls/9')return respond(open);
    if(route===croot+'/compare/'+a+'...'+b+'?per_page=1')
      return respond({files:[{filename:at,status:added?'added':'modified'}],merge_base_commit:{sha:a}});
    if(route===cfork)return respond({fork:true,private:false,parent:{full_name:crepo},full_name:'alice/project-caribou',owner:{login:'alice'}});
    if(route.startsWith(cfork+'/git/ref/heads/cad/frame-'))return branch?respond({object:{sha:b}}):respond({},404);
    if(route===cfork+'/git/blobs')return respond({sha:d},201);
    if(route===cfork+'/git/trees')return respond({sha:f},201);
    if(route===cfork+'/git/commits')return respond({sha:b},201);
    if(route===cfork+'/git/refs'){branch=data.ref;return respond({ref:branch},201);}
    if(route===croot+'/pulls')return respond({...open,title:data.title,head:{sha:b,ref:data.head.split(':')[1]}},201);
    throw Error('Unexpected API call: '+route);
  };
  return {fetchImpl,client:githubCad({fetchImpl,token:'test'}),calls,writes:()=>calls.filter(x=>x.method==='POST')};
}

test('Caribou: list, read and a single-section change: one blob and one tree entry on the fork, one PR upstream',async()=>{
  const {client,calls,writes}=caribou();
  const listed=await client.call('list',{project:'caribou'});
  assert.equal(listed.repo,crepo);
  assert.deepEqual(listed.designs,[{name:'frame',path:cpath}]);
  assert.equal(listed.pulls[0].number,9);
  assert.equal((await client.call('read',{project:'caribou',name:'frame',sha:a})).document,section);
  const pr=await client.call('propose',{...caribouChange,document:widened});
  assert.equal(pr.url,'https://github.com/'+crepo+'/pull/9');
  assert.match(pr.branch,/^cad\/frame-[0-9a-f]{16}$/);
  assert.deepEqual(writes().map(w=>w.route),[cfork+'/git/blobs',cfork+'/git/trees',cfork+'/git/commits',cfork+'/git/refs',croot+'/pulls']);
  assert.equal(Buffer.from(writes()[0].data.content,'base64').toString(),widened,'byte-exact section');
  assert.deepEqual(writes()[1].data,{base_tree:c,tree:[{path:cpath,mode:'100644',type:'blob',sha:d}]},'only the section file changes');
  assert.deepEqual(writes()[2].data.parents,[a]);
  assert.ok(calls.every(x=>x.route.startsWith(croot) || x.route.startsWith(cfork) || x.route==='/user'));
});

test('Caribou: a new blob, dropped or swapped reference, new section or unverified base is refused before any write',async()=>{
  for(const [opts,document,re] of [
    [{},section.replace(STEP,ref('3','step')),/Error: Caribou: document adds blobs\/3{64}\.step and drops blobs\/1{64}\.step; changes must keep the base section's geometry references\. Nothing was committed\.$/],
    [{},section.replace(RECORDS,ref('4','records')),/adds blobs\/4{64}\.records/],
    [{},variant(v=>v.features.push({...v.features[0],id:10,step_blob:ref('5','step')})),/adds blobs\/5{64}\.step/],
    [{},variant(v=>v.features.splice(1,1)),/document drops blobs\/e3b0c442[0-9a-f]{56}\.step \(\+1 more\);/],
    [{},variant(v=>{[v.features[0].step_blob,v.features[1].step_blob]=[v.features[1].step_blob,v.features[0].step_blob];}),/changes import 4's step_blob/],
    [{},variant(v=>{v.features[1].file='03_Power.sc';}),/changes import 6/],
    [{missing:true},widened,/accepts changes to existing sections only\. Nothing was committed/],
    [{base:variant(v=>{v.features[0].step='ISO-10303-21;';})},widened,/section at a{12} features\[0\] \(import 4\): step must be an empty string/],
    [{},section,/unchanged/],
  ]) {
    const {client,writes}=caribou(opts);
    await assert.rejects(client.call('propose',{...caribouChange,document}),re);
    assert.equal(writes().length,0,String(re));
  }
});

test('Caribou: matching hash sets alone cannot authorize adding, omitting or renumbering imports',async()=>{
  const {sameGeometry}=await import('../lib.mjs');
  const withDuplicate=JSON.parse(section);
  withDuplicate.features.push({...withDuplicate.features[0],id:1001});
  const renumbered=JSON.parse(section);
  renumbered.features[0].id=1002;
  for (const [before,after] of [[section,withDuplicate],[withDuplicate,section],[section,renumbered]]) {
    assert.throws(()=>sameGeometry(before,after),/must keep the base section's import IDs/);
  }
});

test('Caribou: inline geometry, links, paths and stray references are refused before any GitHub request',async()=>{
  for(const [fn,re] of [
    [v=>{v.features[0].step='ISO-10303-21;\nHEADER;';},/step must be an empty string/],
    [v=>{v.features[1].records={faces:[]};},/records must be null/],
    [v=>{delete v.features[0].step_blob;},/needs step_blob/],
    [v=>{delete v.features[1].step_blob;},/features\[1\] \(import 6\): needs step_blob \(records_blob is optional\)/],
    [v=>{v.body_components.constructor=1;},/body_components\.constructor: unsupported key/],
    [v=>{Object.defineProperty(v.occurrences[0],'__proto__',{value:{x:1},enumerable:true});},/occurrences\[0\]\.__proto__: unsupported key/],
    [v=>{v.features[0].link='/Users/alice/cad/01_Frame.step';},/unsupported field "link"/],
    [v=>{v.features[0].path='../01_Frame.step';},/unsupported field "path"/],
    [v=>{v.links=[{file:'../power.sc'}];},/design links/],
    [v=>{v.occurrences[0].link={path:'../x.sc'};},/occurrences\[0\]\.link: design links/],
    [v=>{v.features[0].file='../../01_Frame.step';},/plain \.step, \.stp or \.sc file name/],
    [v=>{v.features[0].file='/Users/alice/01_Frame.step';},/file name, not a path/],
    [v=>{v.features[0].file='C:\\cad\\01_Frame.step';},/not a path/],
    [v=>{v.features[0].file='https://example.org/01_Frame.step';},/not a path/],
    [v=>{v.features[0].file='01_Frame.py';},/not a path/],
    [v=>{v.features[0].step_blob='blobs/../'+'1'.repeat(64)+'.step';},/step_blob must be blobs\/<64 lowercase hex>\.step/],
    [v=>{v.features[0].step_blob='blobs/'+'A'.repeat(64)+'.step';},/step_blob must be/],
    [v=>{v.features[0].step_blob='https://example.org/'+STEP;},/step_blob must be/],
    [v=>{v.features[0].step_blob=RECORDS;},/step_blob must be/],
    [v=>{v.features[1].records_blob=ref('2','step');},/records_blob must be/],
    [v=>{v.features[2].note=STEP;},/features\[2\]\.note: geometry references belong only in an import feature/],
    [v=>{v.features[2].mesh_blob=ref('6','stl');},/only supported on import features/],
    [v=>{v.features[2].file='part.step';},/only supported on import features/],
    [v=>{v.format='solidcraft/'+(pin.format+1);},new RegExp('saved by a newer SolidCraft \\(format '+(pin.format+1)+'\\)\\. Arrow runs SolidCraft '+pin.version.replaceAll('.','\\.'))],
    [v=>{v.format='solidcraft/092';},/must be SolidCraft JSON \(format solidcraft\/1 to solidcraft\/\d+\)/],
  ]) {
    const {client,calls}=caribou();
    await assert.rejects(client.call('propose',{...caribouChange,document:variant(fn)}),re);
    assert.equal(calls.length,0,'refused locally: '+re);
  }
});

test('Caribou review: an existing section with the same geometry references is shown; anything else goes to GitHub',async()=>{
  const r=await caribou().client.call('review',{project:'caribou',number:9});
  assert.equal(r.before,section);assert.equal(r.after,widened);assert.equal(r.base_sha,a);assert.equal(r.name,'frame');
  for(const [opts,re] of [
    [{added:true},/adds a Caribou section\. Caribou accepts changes to existing sections only\. Review it on GitHub\./],
    [{head:section.replace(STEP,ref('3','step'))},/pull request adds blobs\/3{64}\.step.*Review it on GitHub\./],
    [{head:variant(v=>{v.links=['../power.sc'];})},/design links are not supported\. Review it on GitHub\./],
  ]) {
    const {client,writes}=caribou(opts);
    await assert.rejects(client.call('review',{project:'caribou',number:9}),re);
    assert.equal(writes().length,0);
  }
  await assert.rejects(caribou({missing:true}).client.call('read',{project:'caribou',name:'frame',sha:a}),/existing sections only/);
});

test('Quiver keeps its rules: a new design with inline import data still goes through; Caribou rules stay Caribou-only',async()=>{
  const loose='{"format":"solidcraft/92","params":[],"features":[{"id":1,"type":"import","file":"../x.step","step":"ISO-10303-21;"}],"links":["../y.sc"]}\n';
  const {client,writes}=fixture();
  assert.equal((await client.call('propose',{...proposal,document:loose})).number,7);
  assert.equal(Buffer.from(writes().find(w=>w.route===fork+'/git/blobs').data.content,'base64').toString(),loose);
  const {client:cc,calls}=caribou();
  await assert.rejects(cc.call('propose',{...caribouChange,document:loose}),/Caribou: /);
  assert.equal(calls.length,0);
});

test('MCP cad_propose on Caribou: edits become one PR; geometry changes and inline data are invalid_argument with no writes',async()=>{
  const propose=GITHUB_TOOLS.find(t=>t.name==='cad_propose');
  for(const t of GITHUB_TOOLS) assert.deepEqual(t.inputSchema.properties.project.enum,['quiver','longshot','caribou']);
  const ok=caribou();
  const pr=await propose.run(githubClient(ok.client,'test'),{...caribouChange,edits:[PARAM]});
  assert.equal(pr.number,9);
  assert.equal(Buffer.from(ok.writes()[0].data.content,'base64').toString(),widened);
  for(const [extra,re,network] of [
    [{edits:[{old_text:STEP,new_text:ref('3','step')}]},/document adds blobs\/3{64}\.step/,true],
    [{document:section.replace(RECORDS,ref('4','records'))},/adds blobs\/4{64}\.records/,true],
    [{document:section},/the document is unchanged/,true],
    [{document:variant(v=>{v.features[0].step='ISO-10303-21;';})},/step must be an empty string/,false],
    [{document:variant(v=>{v.links=['../power.sc'];})},/design links/,false],
    [{document:variant(v=>{v.features[0].file='../01_Frame.step';})},/not a path/,false],
  ]) {
    const t=caribou();
    await assert.rejects(propose.run(githubClient(t.client,'test'),{...caribouChange,...extra}),
      e=>e.code==='invalid_argument' && re.test(e.message));
    assert.equal(t.writes().length,0);
    assert.equal(t.calls.length>0,network,'local checks run before any request');
    assert.ok(t.calls.every(x=>x.method==='GET'));
  }
  const fresh=caribou({missing:true});
  await assert.rejects(propose.run(githubClient(fresh.client,'test'),{...caribouChange,edits:[PARAM]}),/existing sections only/);
  assert.equal(fresh.writes().length,0);
});

test('Gateway: Caribou sign-in returns to its CAD page, browser proposals get the same checks, unknown projects refused',async()=>{
  const origin='https://app.example.test',fake=caribou();
  const gateway=githubGateway({origin,clientId:'app',secret:'server-test-only',fetchImpl:async(url,opts)=>
    url==='https://github.com/login/oauth/access_token'?respond({access_token:'test'}):fake.fetchImpl(url,opts)});
  const server=createServer(gateway).listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const url='http://127.0.0.1:'+server.address().port+'/api/cad/github/';
    let cookie='';
    const post=(path,args)=>fetch(url+path,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(args)});
    assert.equal((await post('connect',{project:'spearhead'})).status,400);
    const read=await post('read',{project:'caribou',name:'frame',sha:a});
    assert.equal((await read.json()).document,section);
    const start=await post('connect',{project:'caribou'});
    assert.equal(start.status,200);
    cookie=start.headers.get('set-cookie').split(';')[0];
    const state=new URL((await start.json()).url).searchParams.get('state');
    const back=await fetch(url+'callback?state='+state+'&code=sample',{redirect:'manual',headers:{cookie}});
    assert.equal(back.status,303);
    assert.equal(back.headers.get('location'),origin+'/#/caribou/overview/cad');
    cookie=back.headers.get('set-cookie').split(';')[0];
    const refused=await post('propose',{...caribouChange,document:section.replace(STEP,ref('3','step')),confirmLogin:'alice'});
    assert.equal(refused.status,400);
    assert.match((await refused.json()).error,/^Caribou: document adds blobs\/3{64}\.step/);
    assert.equal(fake.writes().length,0);
    const opened=await post('propose',{...caribouChange,document:widened,confirmLogin:'alice'});
    assert.equal(opened.status,200);
    assert.equal((await opened.json()).number,9);
  } finally { server.close(); }
});

// ---- Caribou after the move to pt1.5/cad/ (each prototype iteration has its own folder) ----
const npath='pt1.5/cad/solidcraft/frame.json';
test('Caribou: sections in pt1.5/cad/ list, read, review and change in place; older revisions read from the root',async()=>{
  const moved=caribou({at:npath});
  assert.deepEqual((await moved.client.call('list',{project:'caribou'})).designs,[{name:'frame',path:npath}]);
  assert.deepEqual(await moved.client.call('read',{project:'caribou',name:'frame',sha:a}),{path:npath,sha:a,document:section});
  const reviewed=await moved.client.call('review',{project:'caribou',number:9});
  assert.equal(reviewed.path,npath);
  assert.equal(reviewed.after,widened);
  await moved.client.call('propose',{...caribouChange,document:widened});
  assert.deepEqual(moved.writes()[1].data,{base_tree:c,tree:[{path:npath,mode:'100644',type:'blob',sha:d}]},'the section changes where it lives');
  const older=caribou();
  assert.deepEqual(await older.client.call('read',{project:'caribou',name:'frame',sha:a}),{path:cpath,sha:a,document:section});
  await older.client.call('propose',{...caribouChange,document:widened});
  assert.deepEqual(older.writes()[1].data.tree.map(x=>x.path),[cpath],'a base from before the move keeps its path');
});

test('Caribou: a section in pt1.5/cad/ hides a stale copy at the root',async()=>{
  const stale={path:cpath,type:'blob',mode:'100644',size:3,sha:'9'.repeat(40)};
  const both=caribou({at:npath,extra:[{path:'cad',type:'tree',mode:'040000'},{path:'cad/solidcraft',type:'tree',mode:'040000'},stale]});
  assert.deepEqual((await both.client.call('list',{project:'caribou'})).designs,[{name:'frame',path:npath}]);
  assert.equal((await both.client.call('read',{project:'caribou',name:'frame',sha:a})).path,npath);
  assert.ok(!both.calls.some(x=>x.route.endsWith('/git/blobs/'+stale.sha)),'the stale copy is never read');
});

test('Caribou: a file where the pt1.5/cad folder should be is refused',async()=>{
  const odd=caribou({at:npath,extra:[{path:'pt1.5/cad',type:'blob',mode:'100644',size:1,sha:'9'.repeat(40)}]});
  await assert.rejects(odd.client.call('read',{project:'caribou',name:'frame',sha:a}),/not a regular Git tree/);
});
