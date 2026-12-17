import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {production,requestLimits} from '../production.mjs';

test('request limits: anonymous requests share a budget; each signed-in session has its own',()=>{
  let clock=0;
  const allow=requestLimits({anonymous:3,perSession:2,now:()=>clock});
  assert.deepEqual([allow(null),allow(null),allow(null),allow(null)],[true,true,true,false]);
  // A flood without a session can't use up a contributor's requests, nor one session another's.
  assert.deepEqual([allow('s1'),allow('s1'),allow('s1')],[true,true,false]);
  assert.deepEqual([allow('s2'),allow(undefined)],[true,false]);
  clock+=60000;
  assert.deepEqual([allow(null),allow('s1')],[true,true]);
});

// The site's own pages (public/serve.json): no other site may frame them, except the shared sign-in
// bridge, which flights.arrowair.com frames (decision d-899a4).
test('production: pages refuse framing and sniffing; the sign-in bridge stays frameable by flights only',async()=>{
  const home=process.cwd(), site=mkdtempSync(join(tmpdir(),'arrow-site-'));
  mkdirSync(join(site,'dist'));
  writeFileSync(join(site,'dist','index.html'),'<!doctype html><title>Arrow</title>');
  writeFileSync(join(site,'dist','session-bridge.html'),'<!doctype html><title>bridge</title>');
  process.chdir(site);
  const server=createServer(production({})).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const at=path=>fetch('http://127.0.0.1:'+server.address().port+path);
    for(const path of ['/','/index.html','/caribou/overview/cad']){
      const res=await at(path);
      assert.equal(res.status,200,path);
      assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/,path);
      assert.equal(res.headers.get('x-content-type-options'),'nosniff',path);
      assert.equal(res.headers.get('referrer-policy'),'strict-origin-when-cross-origin',path);
      assert.match(res.headers.get('strict-transport-security'),/^max-age=\d+/,path);
    }
    const bridge=await at('/session-bridge.html');
    assert.equal(bridge.status,200);
    assert.equal(bridge.headers.get('content-security-policy'),'frame-ancestors https://flights.arrowair.com');
    assert.equal(bridge.headers.get('cache-control'),'no-cache');
    assert.equal(bridge.headers.get('x-content-type-options'),'nosniff');
  }finally{
    server.close();
    process.chdir(home);
    rmSync(site,{recursive:true,force:true});
  }
});

test('production: missing relay fails closed; single-project, same-origin, no publishing',async()=>{
  const server=createServer(production({})).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/api/cad/github/';
    const post=(route,project='caribou',origin='https://app.arrowair.com')=>fetch(base+route,
      {method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({project})});
    assert.deepEqual(await (await post('session')).json(),{configured:false,login:null});
    assert.equal((await post('list')).status,503);
    assert.equal((await post('read')).status,503);
    assert.equal((await post('list','longshot')).status,403);
    assert.equal((await post('list','caribou','https://not-arrow.example')).status,403);
    assert.equal((await post('publish')).status,404);
    assert.equal((await post('propose')).status,403);
    assert.equal((await post('discuss')).status,403);
  }finally{server.close()}
});

test('production: /api/cad/version names the pinned SolidCraft, uncached and outside the gateway limit',async()=>{
  const {pin}=await import('../solidcraft.mjs');
  const server=createServer(production({})).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const site='http://127.0.0.1:'+server.address().port;
    const res=await fetch(site+'/api/cad/version');
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-type'),'application/json');
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.deepEqual(await res.json(),{solidcraft:pin.version,format:pin.format});
    assert.equal((await fetch(site+'/api/cad/version?after=deploy')).status,200);
    const head=await fetch(site+'/api/cad/version',{method:'HEAD'});
    assert.equal(head.status,200);
    assert.equal(await head.text(),'');
    const post=await fetch(site+'/api/cad/version',{method:'POST'});
    assert.equal(post.status,405);
    assert.equal(post.headers.get('allow'),'GET, HEAD');
    // Polling the version never uses up the gateway's 300 requests a minute.
    for(let i=0;i<305;i++)await (await fetch(site+'/api/cad/version')).arrayBuffer();
    const session=await fetch(site+'/api/cad/github/session',{method:'POST',
      headers:{'content-type':'application/json',origin:'https://app.arrowair.com'},body:JSON.stringify({project:'caribou'})});
    assert.equal(session.status,200);
  }finally{server.close()}
});
