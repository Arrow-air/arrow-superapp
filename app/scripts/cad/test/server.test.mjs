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

test('production: the app\'s scripts and styles are gzipped for a browser that accepts it, with the same headers',async()=>{
  const {request}=await import('node:http');
  const {gunzipSync}=await import('node:zlib');
  const home=process.cwd(), site=mkdtempSync(join(tmpdir(),'arrow-site-'));
  mkdirSync(join(site,'dist','assets'),{recursive:true});
  const script='export const x="'+'a'.repeat(20000)+'";\n';
  writeFileSync(join(site,'dist','index.html'),'<!doctype html><title>Arrow</title>');
  writeFileSync(join(site,'dist','assets','index-Ab1_-x.js'),script);
  writeFileSync(join(site,'dist','assets','index-Ab1_-x.css'),'body{color:red}');
  process.chdir(site);
  const server=createServer(production({})).listen(0,'127.0.0.1');
  const get=(path,headers={},method='GET')=>new Promise((resolve,reject)=>{
    const r=request({host:'127.0.0.1',port:server.address().port,path,method,headers},res=>{
      const parts=[];res.on('data',d=>parts.push(d));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));
    });
    r.on('error',reject);r.end();
  });
  try{
    await once(server,'listening');
    const zipped=await get('/assets/index-Ab1_-x.js',{'accept-encoding':'gzip, deflate, br'});
    assert.equal(zipped.status,200);
    assert.equal(zipped.headers['content-encoding'],'gzip');
    assert.equal(zipped.headers['content-type'],'application/javascript; charset=utf-8');
    assert.equal(zipped.headers.vary,'Accept-Encoding');
    assert.equal(zipped.headers['x-content-type-options'],'nosniff');
    assert.match(zipped.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.equal(gunzipSync(zipped.body).toString(),script);
    assert.ok(zipped.body.length<1000);
    const head=await get('/assets/index-Ab1_-x.js',{'accept-encoding':'gzip'},'HEAD');
    assert.equal(head.headers['content-length'],zipped.headers['content-length']);assert.equal(head.body.length,0);
    assert.equal((await get('/assets/index-Ab1_-x.css',{'accept-encoding':'gzip'})).headers['content-type'],'text/css; charset=utf-8');
    // Without gzip, the file as it is; outside dist/assets or not a script or style, serve-handler as before.
    const plain=await get('/assets/index-Ab1_-x.js');
    assert.equal(plain.headers['content-encoding'],undefined);assert.equal(plain.body.toString(),script);
    for(const path of ['/index.html','/assets/../index.html','/assets/%2e%2e%2findex.html','/assets/missing.js'])
      assert.equal((await get(path,{'accept-encoding':'gzip'})).headers['content-encoding'],undefined,path);
  }finally{
    server.close();
    process.chdir(home);
    rmSync(site,{recursive:true,force:true});
  }
});
