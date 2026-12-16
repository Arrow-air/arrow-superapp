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
