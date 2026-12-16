import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {githubCad} from '../github.mjs';
import {preview} from '../stage/server.mjs';

const base='a'.repeat(40), head='b'.repeat(40), tree='e'.repeat(40), blob='c'.repeat(40);
const doc='{"format":"solidcraft/92","params":[],"features":[]}';
const args={name:'demo',base_sha:base,branch:'cad/demo',document:doc,confirmLogin:'alice',project:'quiver',title:'Demo',expected_head:head};
const file='cad/solidcraft/demo.json',parent='Arrow-air/project-quiver',fork='alice/project-quiver';
function stub(options={}){
  const writes=[],calls=[];
  const fetchImpl=async (url,opts)=>{
    const data=opts.body?JSON.parse(opts.body):{};
    if(url==='https://github.com/login/oauth/access_token'){
      assert.equal(data.redirect_uri,'https://preview.example/api/cad/github/callback');
      assert.ok(data.code_verifier.length>32);return Response.json({access_token:'tester'});
    }
    const path=new URL(url).pathname;
    calls.push(path);
    if(path.startsWith('/repos/'+fork)){
      assert.equal(opts.headers.Authorization,undefined);
      assert.equal(opts.method,'GET');
      const sub=path.slice(('/repos/'+fork).length);
      if(!sub)return Response.json({private:false,fork:true,owner:{login:'alice'},full_name:fork,parent:{full_name:options.other?'evil/other':parent}});
      if(sub.startsWith('/git/ref/heads/'))return Response.json({object:{type:'commit',sha:options.moved?'d'.repeat(40):head}});
      if(sub==='/commits/'+head)return Response.json({sha:head,parents:[{sha:options.stale?blob:base}],commit:{tree:{sha:tree}},
        files:[{filename:file,status:'added',sha:blob},...(options.extra?[{}]:[])]});
      if(sub==='/git/trees/'+tree)return Response.json({tree:[{path:file,sha:blob,type:'blob',mode:options.link?'120000':'100644',size:doc.length}]});
      if(sub==='/git/blobs/'+blob)return new Response(options.mismatch?doc+' ':doc+'\n');
    }
    assert.equal(opts.headers.Authorization,'Bearer tester');
    if(path==='/user')return Response.json({login:'alice',id:options.id||32});
    if(path==='/repos/'+parent+'/git/ref/heads/main')return Response.json({object:{sha:options.mainMoved?blob:base}});
    if(path==='/repos/'+parent+'/git/trees/'+base)return Response.json({tree:[],sha:tree});
    if(path==='/repos/'+parent+'/pulls'){
      const p={number:17,head:{sha:head},base:{sha:base},title:'Demo'};
      if(opts.method==='GET')return Response.json(options.already?[p]:[]);
      writes.push({path,data});return Response.json(p);
    }
    throw Error('Unexpected request');
  };
  return {fetchImpl,writes,calls,client:githubCad({token:'tester',fetchImpl})};
}
test('personal fork is anonymous read-only; verifying makes no write, publish opens exactly one PR',async()=>{
  const g=stub();
  const checked=await g.client.call('verify-fork',args);
  assert.equal(checked.head_sha,head);assert.equal(g.writes.length,0);
  assert.equal((await g.client.call('submit-fork',args)).number,17);
  assert.deepEqual(g.writes,[{path:'/repos/'+parent+'/pulls',data:{title:'Demo',body:'',head:'alice:cad/demo',base:'main',maintainer_can_modify:false}}]);
  const retry=stub({already:true});
  assert.equal((await retry.client.call('submit-fork',args)).number,17);assert.equal(retry.writes.length,0);
});
for(const [name,pattern] of [['extra',/one commit/],['stale',/one commit/],['link',/ordinary JSON/],
  ['mismatch',/differs/],['other',/public fork/],['moved',/branch moved/],['mainMoved',/Main moved/]]){
  test('no PR if '+name,async()=>{
    const g=stub({[name]:true});
    await assert.rejects(g.client.call('submit-fork',args),pattern);
    assert.equal(g.writes.length,0);
  });
}
test('rejects a different account, non-CAD branch, missing verified head or private section',async()=>{
  for(const bad of [{confirmLogin:'bob'},{branch:'main'},{branch:'cad/../../main'},{expected_head:''},{project:'caribou'}]){
    const g=stub();await assert.rejects(g.client.call('submit-fork',{...args,...bad}));assert.equal(g.writes.length,0);
  }
});
test('private staging fails closed and requires the invited numeric ID, exact origin, fresh state and account',async()=>{
  const origin='https://preview.example', editorOrigin='https://editor.example';
  const config={origin,editorOrigin,clientId:'client',secret:'example',site:'./public'};
  assert.throws(()=>preview(config));
  assert.throws(()=>preview({...config,editorOrigin:origin,allowedUsers:new Set(['32'])}));
  for(const id of [32,43,51,52]){
    const invited=id===51||id===52;
    const reviewers={ids:['51','52'],until:Date.now()+(id===52?-60000:60000)};
    const g=stub({id});
    const server=createServer(preview({...config,fetchImpl:g.fetchImpl,reviewers,allowedUsers:new Set(['32']),
      publish:invited?async()=>({unexpected:true}):undefined})).listen(0,'127.0.0.1');
    await once(server,'listening');
    const url='http://127.0.0.1:'+server.address().port;
    let cookie='';
    async function hit(path,body,from=origin){
      const {request}=await import('node:http');
      return new Promise((resolve,reject)=>{
        const r=request(url+path,{method:body?'POST':'GET',headers:{host:'preview.example',cookie,origin:from,'Content-Type':'application/json'}},res=>{
          let data='';res.on('data',x=>data+=x);res.on('end',()=>resolve({status:res.statusCode,data,headers:res.headers}));
        });r.on('error',reject);r.end(body?JSON.stringify(body):undefined);
      });
    }
    try{
      const api='/api/cad/github/';
      assert.match((await hit('/')).data,/Continue with GitHub/);
      assert.equal((await hit('/arrow-icon.png')).status,404);
      const transfer='/assets/DesktopWorker-a0_Z9.js';
      assert.equal((await hit(transfer)).status,404);
      assert.match((await hit('/')).headers['content-security-policy'],/connect-src 'self';/);
      assert.equal((await hit(api+'list',args)).status,401);
      assert.equal((await hit(api+'connect',args,editorOrigin)).status,403);
      const step=await hit(api+'connect',invited?{project:'caribou'}:args);
      assert.equal(step.status,200);
      cookie=step.headers['set-cookie'][0].split(';')[0];
      const redirect=new URL(JSON.parse(step.data).url);
      assert.equal(redirect.searchParams.get('redirect_uri'),origin+api+'callback');
      const callback=api+'callback?code=sample&state='+redirect.searchParams.get('state');
      assert.equal((await hit(callback+'-wrong')).status,403);
      const result=await hit(callback);
      assert.equal((await hit(callback)).status,403);
      if(id===51){
        assert.equal(result.status,303);cookie=result.headers['set-cookie'][0].split(';')[0];
        assert.deepEqual(JSON.parse((await hit(api+'session',{})).data),{configured:false,login:null,reviewer:true});
        const policy=(await hit(transfer)).headers['content-security-policy'];
        const urls=policy.split('connect-src ')[1].split(';')[0].split(' ');
        assert.equal(new Set(urls).size,2);
        for(const url of urls)assert.match(url,/^https:\/\/supabase\.arrowair\.com\/storage\/v1\/object\/public\/sa-cad-pt15-public-v1\/sha256\/[a-f0-9]{64}$/);
        assert.match((await hit('/assets/Other-a0_Z9.js')).headers['content-security-policy'],/connect-src 'self';/);
        for(const route of ['discuss','publish-options','publish','propose','verify-fork','submit-fork'])
          assert.equal((await hit(api+route,{...args,project:'caribou'})).status,403);
        assert.equal((await hit(api+'list',args)).status,403);
        assert.equal((await hit(api+'disconnect',{})).status,200);
        assert.equal(g.writes.length,0);continue;
      }
      if(id!==32){assert.equal(result.status,403);continue}
      assert.equal(result.status,303);cookie=result.headers['set-cookie'][0].split(';')[0];
      assert.match(result.headers['set-cookie'][0],/Secure; HttpOnly; SameSite=Lax/);
      assert.equal(JSON.parse((await hit(api+'session',{})).data).login,'alice');
      assert.equal((await hit(api+'propose',args)).status,403);
      assert.equal((await hit(api+'verify-fork',args)).status,200);
      assert.equal((await hit(api+'submit-fork',{...args,confirmLogin:'bob'})).status,403);
      assert.equal((await hit(api+'disconnect',{})).status,200);
      assert.equal((await hit(api+'verify-fork',args)).status,401);
      assert.equal(g.writes.length,0);
    }finally{server.close();}
  }
});
