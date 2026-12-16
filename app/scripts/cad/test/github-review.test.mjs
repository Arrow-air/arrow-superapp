// PR status, checks fallback and pinned discussion through the shared adapter and gateway.
// Fake GitHub only: no network, no credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {githubCad} from '../github.mjs';
import {githubGateway} from '../github-gateway.mjs';

const repo='Arrow-air/project-quiver',root='/repos/'+repo;
const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40);
const respond=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers});

function github(opts={}) {
  const calls=[];
  let head=b;
  const pull=()=>({number:7,title:'Widen plate',state:opts.closed?'closed':'open',merged_at:null,draft:false,
    user:{login:opts.author||'bob'},head:{sha:head,label:'bob:cad/plate-1'},base:{ref:'main'},
    mergeable_state:'blocked',changed_files:1,commits:1,comments:2,updated_at:'2026-12-15T20:00:00Z',
    secret_field:'never-returned'});
  const fetchImpl=async(url,{method,headers,body})=>{
    const route=url.replace('https://api.github.com','');
    calls.push({method,route,auth:headers.Authorization||null,data:body?JSON.parse(body):null});
    if(route==='/user')return respond({login:'alice'});
    if(route===root+'/pulls/7'){
      const p=pull();
      if(opts.moveAfterPost && calls.some(x=>x.method==='POST'))p.head.sha=c;
      return respond(p);
    }
    if(route===root+'/pulls/7/reviews?per_page=100')return respond([
      {user:{login:'carol'},state:'APPROVED',commit_id:a,submitted_at:'2026-12-14T00:00:00Z',html_url:'https://github.com/x#r1',body:'ok'},
      {user:{login:'dave'},state:'CHANGES_REQUESTED',commit_id:b,html_url:'javascript:alert(1)',body:'thicker'}]);
    if(route===root+'/issues/7/comments?per_page=100')return respond([
      {user:{login:'carol'},body:'<script>x</script> looks fine',created_at:'2026-12-14T00:00:00Z',html_url:'https://github.com/x#c1'}]);
    if(route===root+'/commits/'+b+'/check-runs?per_page=100'){
      if(opts.checks==='denied')return respond({message:'Resource not accessible by integration'},403);
      if(opts.checks==='anon-only')return headers.Authorization?respond({},403):respond({check_runs:[{name:'build',status:'completed',conclusion:'success',html_url:'https://github.com/x/runs/1'}]});
      if(opts.checks==='rate')return respond({},403,{'x-ratelimit-remaining':'0'});
      return respond({check_runs:[{name:'build',status:'completed',conclusion:'failure',html_url:'https://github.com/x/runs/1',details_url:'https://ci.example/1'}]});
    }
    if(route===root+'/commits/'+b+'/status'){
      if(opts.checks)return respond({},opts.checks==='rate'?429:404);
      return respond({state:'pending',statuses:[{context:'ci/ext',state:'pending',description:'queued',target_url:'https://ci.example/2'}]});
    }
    if(method==='POST' && route===root+'/issues/7/comments')return respond({id:1,html_url:'https://github.com/'+repo+'/pull/7#issuecomment-1'},201);
    if(method==='POST' && route===root+'/pulls/7/reviews')return respond({id:2,commit_id:opts.otherCommit?c:JSON.parse(body).commit_id,html_url:'https://github.com/'+repo+'/pull/7#pullrequestreview-2'},200);
    throw Error('Unexpected API call: '+method+' '+route);
  };
  return {fetchImpl,calls,client:githubCad({fetchImpl,token:'test'}),writes:()=>calls.filter(x=>x.method==='POST'),move:sha=>{head=sha}};
}

test('status: state, head, reviews pinned to commits, plain text discussion, checks and statuses; only github.com links',async()=>{
  const {client,writes}=github();
  const s=await client.call('status',{project:'quiver',number:7});
  assert.equal(s.state,'open');assert.equal(s.head_sha,b);assert.equal(s.mergeable_state,'blocked');
  assert.equal(s.links.checks,'https://github.com/'+repo+'/pull/7/checks');
  assert.deepEqual(s.reviews.map(r=>[r.user,r.state,r.current]),[['carol','APPROVED',false],['dave','CHANGES_REQUESTED',true]]);
  assert.equal(s.reviews[1].url,null);
  assert.equal(s.comments[0].body,'<script>x</script> looks fine');
  assert.deepEqual(s.checks,[{name:'build',status:'completed',conclusion:'failure',url:'https://github.com/x/runs/1'}]);
  assert.equal(s.statuses.state,'pending');assert.equal(s.statuses.contexts[0].url,null);
  assert(!JSON.stringify(s).includes('never-returned'));
  assert.equal(writes().length,0);
});

test('status: missing Checks permission retries anonymously, then falls back to GitHub links; rate limits never retry',async()=>{
  const anon=github({checks:'anon-only'});
  const s=await anon.client.call('status',{project:'quiver',number:7});
  assert.equal(s.checks[0].conclusion,'success');
  assert.deepEqual(anon.calls.filter(x=>x.route.includes('/check-runs')).map(x=>!!x.auth),[true,false]);
  const denied=await github({checks:'denied'}).client.call('status',{project:'quiver',number:7});
  assert.equal(denied.checks,null);assert.equal(denied.statuses,null);
  assert.equal(denied.links.checks,'https://github.com/'+repo+'/pull/7/checks');
  const rate=github({checks:'rate'});
  assert.equal((await rate.client.call('status',{project:'quiver',number:7})).checks,null);
  assert.equal(rate.calls.filter(x=>x.route.includes('/check-runs')).length,1);
  const signedOut=github();
  await githubCad({fetchImpl:signedOut.fetchImpl}).call('status',{project:'quiver',number:7});
  assert(signedOut.calls.every(x=>x.auth===null));
  await assert.rejects(signedOut.client.call('status',{project:'quiver',number:0}),/Invalid pull request/);
});

test('discuss: comment and verdicts are pinned to the reviewed head and say so; one write each',async()=>{
  const g=github();
  const r=await g.client.call('discuss',{project:'quiver',number:7,head_sha:b,body:' Fillet looks thin. ',event:'comment',confirmLogin:'alice'});
  assert.equal(r.moved,false);assert.match(r.url,/issuecomment-1$/);
  assert.deepEqual(g.writes()[0].data,{body:'Fillet looks thin.\n\n<sub>Arrow Shared CAD · reviewed at '+b+'</sub>'});
  await g.client.call('discuss',{project:'quiver',number:7,head_sha:b,event:'approve',confirmLogin:'alice'});
  assert.deepEqual(g.writes()[1].data,{commit_id:b,event:'APPROVE',body:'<sub>Arrow Shared CAD · reviewed at '+b+'</sub>'});
  await g.client.call('discuss',{project:'quiver',number:7,head_sha:b,body:'Needs 3 mm',event:'request_changes'});
  assert.equal(g.writes()[2].data.event,'REQUEST_CHANGES');
  assert.equal(g.writes().length,3);
  assert(g.writes().every(x=>!x.route.includes('/merge')));
});

test('discuss: moved head, closed PR, own PR verdicts, wrong account, empty text or unknown event: nothing posted',async()=>{
  const g=github();
  const base={project:'quiver',number:7,head_sha:b,body:'ok',confirmLogin:'alice'};
  g.move(c);
  await assert.rejects(g.client.call('discuss',base),/New commits were pushed/);
  g.move(b);
  await assert.rejects(github({closed:true}).client.call('discuss',base),/closed/);
  const own=github({author:'alice'});
  await assert.rejects(own.client.call('discuss',{...base,event:'approve'}),/your own pull request/);
  await own.client.call('discuss',{...base,event:'review'});
  assert.equal(own.writes()[0].data.event,'COMMENT');
  await assert.rejects(g.client.call('discuss',{...base,confirmLogin:'mallory'}),/account changed/);
  await assert.rejects(g.client.call('discuss',{...base,body:'  '}),/Write a comment/);
  await assert.rejects(g.client.call('discuss',{...base,event:'merge'}),/Choose one of/);
  await assert.rejects(g.client.call('discuss',{...base,head_sha:'b'.repeat(7)}),/full commit SHA/);
  await assert.rejects(githubCad({fetchImpl:g.fetchImpl}).call('discuss',base),/Connect GitHub/);
  assert.equal(g.writes().length,0);
  const late=github({moveAfterPost:true});
  assert.equal((await late.client.call('discuss',base)).moved,true);
  await assert.rejects(github({otherCommit:true}).client.call('discuss',{...base,event:'review'}),/another commit/);
});

test('gateway: status is public; discuss needs the session and the confirmed account; sign-in returns to the same PR page',async()=>{
  const origin='https://app.example.test',fake=github();
  const gateway=githubGateway({origin,clientId:'app',secret:'server-test-only',fetchImpl:async(url,opts)=>
    url==='https://github.com/login/oauth/access_token'?respond({access_token:'test'}):fake.fetchImpl(url,opts)});
  const server=createServer(gateway).listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const url='http://127.0.0.1:'+server.address().port+'/api/cad/github/';
    let cookie='';
    const post=(path,args)=>fetch(url+path,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(args)});
    const status=await post('status',{project:'quiver',number:7});
    assert.equal(status.status,200);assert.equal((await status.json()).head_sha,b);
    const comment={project:'quiver',number:7,head_sha:b,body:'ok',event:'comment'};
    assert.equal((await post('discuss',{...comment,confirmLogin:'alice'})).status,403);
    const signIn=async(ret)=>{
      cookie='';
      const start=await post('connect',{project:'quiver',return:ret});
      cookie=start.headers.get('set-cookie').split(';')[0];
      const state=new URL((await start.json()).url).searchParams.get('state');
      const r=await fetch(url+'callback?state='+state+'&code=sample',{redirect:'manual',headers:{cookie}});
      assert.equal(r.status,303);
      cookie=r.headers.get('set-cookie').split(';')[0];
      return r.headers.get('location');
    };
    assert.equal(await signIn('/quiver/overview/cad?pr=7'),origin+'/#/quiver/overview/cad?pr=7');
    for(const bad of ['/longshot/overview/cad','//evil.example','/quiver/overview/cad#x','/quiver/overview/cad?pr=7%0d',undefined])
      assert.equal(await signIn(bad),origin+'/#/quiver/overview/cad');
    assert.equal((await post('discuss',comment)).status,403);
    assert.equal((await post('discuss',{...comment,confirmLogin:'bob'})).status,403);
    const ok=await post('discuss',{...comment,confirmLogin:'alice'});
    assert.equal(ok.status,200);assert.equal((await ok.json()).moved,false);
    fake.move(c);
    const stale=await post('discuss',{...comment,confirmLogin:'alice'});
    assert.equal(stale.status,400);assert.match((await stale.json()).error,/New commits/);
    assert.equal((await post('merge',{project:'quiver',number:7,confirmLogin:'alice'})).status,404);
    assert.equal(fake.writes().length,1);
  } finally { server.close(); }
});
