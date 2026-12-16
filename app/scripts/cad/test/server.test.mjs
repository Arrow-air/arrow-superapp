import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {production} from '../production.mjs';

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
