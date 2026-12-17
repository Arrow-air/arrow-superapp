import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import details from '../../../src/modules/cad/details.json' with {type:'json'};
import {airframeCache, fullHash, sections} from '../../../src/modules/cad/assembly.ts';
import {releases} from '../../../src/modules/cad/releases.ts';
import {emptyStep, matchesSection, aircraftPackage} from '../../../src/modules/cad/DesktopFile.ts';
import {pins} from '../../../src/modules/cad/QuickMesh.ts';
import {publicReads} from '../read-cache.mjs';
import {CARIBOU_SECTIONS} from '../lib.mjs';

const native=Object.keys(details), names=sections.map(s=>s.key);
const sha='a'.repeat(40);
const step={
  frame:'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286',
  'mounts-and-guides':'4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106',
  'landing-gear':'83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f',
};
const imported=name=>({type:'import',step:'',records:null,...(details[name]?
  {step_blob:emptyStep,records_blob:'blobs/'+details[name].records+'.records',link_faces:[]}:
  {step_blob:'blobs/'+step[name]+'.step'})});

test('the aircraft needs all ten complete documents, not their import names or a mutable ref',async t=>{
  // Each release's exact sources pick that release; one section of the other release picks none.
  for(const release of releases){
    const other=releases.find(r=>r!==release);
    const fixtures=new Map([...Object.entries(release.airframe).map(([k,v])=>[k,v.src]),
      ...native.map(k=>[k,release.details[k].src]),
      ...Object.entries(other.airframe).map(([k,v])=>['other '+k,v.src]),...native.map(k=>['other '+k,other.details[k].src])]);
    const digest=t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
      Uint8Array.from(Buffer.from(fixtures.get(new TextDecoder().decode(bytes))||'00','hex')).buffer);
    const items=names.map(key=>({key,text:key}));
    assert.equal(await airframeCache(items.slice().reverse()),release.hash);
    for(const {key} of items){
      assert.equal(await airframeCache(items.filter(i=>i.key!==key)),'');
      assert.equal(await airframeCache(items.map(i=>i.key===key?{...i,text:key+' edit'}:i)),'');
      const mixed=items.map(i=>i.key===key?{...i,text:'other '+key}:i);
      if(other.airframe[key]?.src!==release.airframe[key]?.src && other.details[key]?.src!==release.details[key]?.src)
        assert.equal(await airframeCache(mixed),'',key);
    }
    digest.mock.restore();
  }
  assert.equal(fullHash,releases.at(-1).hash);
});
test('published overview meshes are complete, hash-pinned and have valid picking ranges',()=>{
  assert.deepEqual(names,CARIBOU_SECTIONS);
  for(const [release,total,boxes] of [[releases[0],22742,725],[releases[1],22678,733]]){
  const airframe=Object.entries(release.airframe).map(([name,{src}])=>pins.find(p=>p.name===name&&p.src===src));
  assert.ok(airframe.every(Boolean));
  let count=airframe.reduce((n,p)=>n+p.count,0),markers=0;
  for(const [key,p] of Object.entries(release.details)){
    const data=readFileSync(new URL('../../../public/cad/pt15/'+p.preview+'.bin',import.meta.url));
    assert.equal(data.length,p.meshBytes);
    assert.equal(createHash('sha256').update(data).digest('hex'),p.preview);
    const bytes=gunzipSync(data),len=bytes.readUInt32LE();
    assert.equal(bytes.length,p.inflated);
    const {rows,approx,k,v,i}=JSON.parse(bytes.subarray(4,4+len));
    assert.equal(k,Number(p.idx));assert.equal(rows.length,p.count);
    assert.equal(new Set(rows.map(r=>r[0])).size,p.count);
    assert.equal(rows.at(-1)[1],i);
    assert.equal(approx,p.markers);
    assert.equal(4+Math.ceil(len/4)*4+12*v+4*i,bytes.length);
    const start=bytes.length-4*i;
    for(let j=0;j<i;j++)if(bytes.readUInt32LE(start+4*j)>=v)assert.fail(key+' index out of range');
    for(let j=0;j<rows.length;j++)assert.ok(rows[j][0]&&rows[j][1]%3===0&&rows[j][1]>(rows[j-1]?.[1]??0));
    count+=rows.length;markers+=approx;
  }
  assert.equal(count,total);assert.equal(markers,boxes);assert.equal(count,release.parts);
  }
});
test('one snapshot, including all native records; no cross-section or cross-revision substitutions',async()=>{
  const project='caribou';
  const reader=(tamper,includeFrame=true)=>publicReads(async(action,args)=>{
    if(action==='list')return {base_sha:sha,designs:names.map(name=>({name}))};
    const f=imported(args.name);
    return {sha:tamper==='commit'&&args.name==='sensors'?'b'.repeat(40):sha,
      document:JSON.stringify({features:[args.name==='power'&&tamper==='record'?imported('sensors'):f]})};
  },{includeFrame});
  assert.equal((await reader()('list',{project})).designs.length,10);
  assert.equal((await reader('',false)('list',{project})).designs.length,1);
  for(const mode of ['commit','record'])await assert.rejects(reader(mode)('list',{project}),/temporarily/);
  for(const key of names)for(const name of names)assert.equal(matchesSection(key,imported(name)),key===name);
});
test('reject missing geometry before reading any ZIP members',async()=>{
  for(const {hash} of releases)
    await assert.rejects(aircraftPackage(undefined,async url=>{
      assert.ok(url.endsWith(hash));return new Response('incomplete');
    },[],hash),/incomplete/);
  await assert.rejects(aircraftPackage(undefined,async()=>assert.fail('fetched'),[],'0'.repeat(64)),/published release/);
});

test('a section requests the pinned byte range only; corrupt compressed bytes fail closed',async()=>{
  // An unchanged section (the same record in both releases) reads the 16 Dec release; the 17 Dec
  // Power its own record in the 17 Dec release.
  for(const [key,release] of [['sensors',releases[0]],['power',releases[0]],['power',releases[1]]]){
    const p=release.details[key];
    const feature={...imported(key),records_blob:'blobs/'+p.records+'.records',id:1};
    const text=JSON.stringify({format:'solidcraft/92',params:[],features:[feature]});
    await assert.rejects(aircraftPackage({key,text},async(url,options)=>{
      assert.ok(url.endsWith(release.hash));
      assert.equal(options.headers.Range,'bytes='+p.start+'-'+(p.start+p.length-1));
      return new Response(new Uint8Array(p.length),{status:206});
    }),/damaged/);
  }
});
