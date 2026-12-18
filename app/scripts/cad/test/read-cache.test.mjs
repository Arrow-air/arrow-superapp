import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {publicReads} from '../read-cache.mjs';
import {relay} from '../production.mjs';
import {readerClient} from '../reader.mjs';

const project='caribou', sha='a'.repeat(40);
const hashes={'mounts-and-guides':'d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1',
  frame:'0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00'};
function fixture(includeFrame=true){
  const calls=[];
  const clock={at:1,offline:false};
  const read=publicReads(async(action,args)=>{
    calls.push(action);
    if(clock.offline)throw Error('offline');
    if(action==='list')return {base_sha:clock.sha||sha,designs:Object.keys(hashes).map(name=>({name})),pulls:[{number:1}]};
    if(action==='read')return {sha:args.sha,document:JSON.stringify({features:[{type:'import',step_blob:'blobs/'+(clock.invalid?'wrong':hashes[args.name])+'.step'}]})};
    return {number:args.number};
  },{includeFrame,now:()=>clock.at});
  return {read,clock,calls};
}
test('25 visitors share a single refresh; immutable sections survive a listing refresh',async()=>{
  const {read,calls,clock}=fixture();
  await Promise.all(Array.from({length:25},()=>read('list',{project})));
  for(const name of Object.keys(hashes))await read('read',{project,sha,name});
  assert.deepEqual(calls,['list','read','read']);
  clock.at+=91000;
  await read('list',{project});
  assert.deepEqual(calls,['list','read','read','list']);
  clock.sha='b'.repeat(40);clock.at+=91000;
  assert.equal((await read('list',{project})).base_sha,clock.sha);
  assert.equal(calls.length,7);
});
test('serve only labeled, complete snapshots during outages; no stale PR states',async()=>{
  const {read,clock,calls}=fixture();
  await read('list',{project});
  clock.at+=92000;clock.offline=true;
  const old=await read('list',{project});
  assert.equal(old.staleAt,1);assert.deepEqual(old.pulls,[]);
  await read('read',{project,sha,name:'frame'});
  await assert.rejects(read('status',{project,number:12}));
  clock.at+=86400000;
  await assert.rejects(read('list',{project}),/temporarily/);
  clock.at+=31000;clock.offline=false;clock.sha='b'.repeat(40);clock.invalid=true;
  await assert.rejects(read('list',{project}),/temporarily/);
  assert.ok(calls.length);
});
test('section allowlist and project checked before a read; review status is not retained',async()=>{
  const {read,calls}=fixture(false);
  await assert.rejects(read('publish',{project}));
  await assert.rejects(read('list',{project:'quiver'}));
  await assert.rejects(read('read',{project,name:'frame',sha}));
  assert.equal(calls.length,0);
  assert.deepEqual((await read('list',{project})).designs,[{name:'mounts-and-guides'}]);
  await read('status',{project,number:1});await read('status',{project,number:1});
  assert.equal(calls.filter(a=>a==='status').length,2);
});
test('relay sends no draft or user data, refuses writes, never follows redirects',async()=>{
  const f=relay('relay-token',async(url,o)=>{
    assert.equal(url,'https://cad-reader.arrowair.com/read');assert.equal(o.redirect,'error');
    assert.equal(o.headers.Authorization,'Bearer relay-token');
    assert.deepEqual(JSON.parse(o.body),{method:'list',project});
    return Response.json({base_sha:sha});
  });
  assert.equal((await f('list',{project,document:'local',title:'private'})).base_sha,sha);
  await assert.rejects(f('publish',{project}));
  await assert.rejects(relay(undefined)('list',{project}));
});
test('reader requires a single public repository and a strictly read-only token',async()=>{
  const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  for(const wrong of [{contents:'write'},{issues:'read'},{pull_requests:'write'}]){
    let requests=0;
    const read=readerClient(key,async(url,options)=>{
      requests++;
      const req=JSON.parse(options.body);
      assert.deepEqual(req.repository_ids,[1196226257]);
      assert.ok(Object.values(req.permissions).every(v=>v==='read'));
      return Response.json({token:'fake',repositories:[{id:1196226257,private:false}],
        permissions:{...req.permissions,...wrong},expires_at:new Date(Date.now()+3600000)});
    });
    await assert.rejects(read('publish',{project}));
    await assert.rejects(read('list',{project}),/Unexpected read grant/);
    assert.equal(requests,1);
  }
});

test('gear is optional on past commits but must match the exact approved import when listed',async()=>{
  const gear='71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575';
  const list=async(names,hash=gear)=>{
    const read=publicReads(async(action,args)=>{
      if(action==='list')return {base_sha:sha,designs:names.map(name=>({name}))};
      const key=args.name==='landing-gear'?hash:hashes[args.name];
      return {sha:args.sha,document:JSON.stringify({features:[{type:'import',step_blob:'blobs/'+key+'.step'}]})};
    },{includeFrame:true});
    return read('list',{project});
  };
  const names=[...Object.keys(hashes),'landing-gear'];
  assert.equal((await list(names)).designs.length,3);
  await assert.rejects(list(names,'wrong'),/temporarily/);
  // The 16 Dec landing gear import (dropped 18 Dec, Caribou #86).
  await assert.rejects(list(names,'83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f'),/temporarily/);
  await assert.rejects(list(['frame','landing-gear']),/temporarily/);
  await assert.rejects(list([...names,'landing-gear']),/temporarily/);
  await assert.rejects(fixture(false).read('read',{project,name:'landing-gear',sha}));
});
