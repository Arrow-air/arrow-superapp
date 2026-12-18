import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {aircraftDownload, aircraftMegabytes, airframeCache, fullHash, isFullRelease, sections}
  from '../../../src/modules/cad/assembly.ts';
import {anyDetail, detailRelease, releases, releaseSections} from '../../../src/modules/cad/releases.ts';
import {emptyStep, matchesSection, aircraftPackage} from '../../../src/modules/cad/DesktopFile.ts';
import {pins} from '../../../src/modules/cad/QuickMesh.ts';
import {decodeOverview} from '../../../src/modules/cad/OverviewMesh.ts';
import {publicReads} from '../read-cache.mjs';
import {CARIBOU_SECTIONS} from '../lib.mjs';

// Every section of any release.
const names=sections.map(s=>s.key);
// The 17 Dec release with section 10, Longshot, dropped on 18 Dec after Caribou #88: its archive, and
// Longshot's record, source and overview layer.
const dec17={hash:'7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d',
  records:'640e92867d07f97334a30c252ec946ed383e3d64fd2d58ae2e2a6ec2b139ba85',
  src:'280437140f95a37f5bc128f15836276515b1bf435e3bfabd2c8cedf4a82b08b9',
  layer:'2a8005f6d27fefad5ae152c534a91538a8a450269ed55be2f57893456d8ab740'};
const sha='a'.repeat(40);
const step={
  frame:'0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00',
  'mounts-and-guides':'d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1',
  'landing-gear':'71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575',
};
// The 15–16 Dec release's sources that differ from the 17 Dec ones (dropped 18 Dec, Caribou #86).
const dec16={frame:'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
  'mounts-and-guides':'0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
  'landing-gear':'8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
  power:'156947659e46474bdcd06e3c39af1b6bebb7127bae5adc62dffed8cd63c2f8e5',
  fasteners:'501cba36e10bbf8731beb80b75a6d9f43bfce65b569feeb18d94f535d094546f'};
const imported=name=>({type:'import',step:'',records:null,...(anyDetail(name)?
  {step_blob:emptyStep,records_blob:'blobs/'+anyDetail(name).records+'.records',link_faces:[]}:
  {step_blob:'blobs/'+step[name]+'.step'})});

test('the aircraft needs every complete document of its release, not their import names or a mutable ref',async t=>{
  // The release's exact sources pick it; any other text for one section picks none, the 16 Dec
  // baseline's included. The 18 Dec release has nine sections.
  assert.deepEqual(releases.map(r=>releaseSections(r).length),[9]);
  for(const release of releases){
    const native=Object.keys(release.details);
    const fixtures=new Map([...Object.entries(release.airframe).map(([k,v])=>[k,v.src]),
      ...native.map(k=>[k,release.details[k].src]),
      ...Object.entries(dec16).map(([k,src])=>['old '+k,src]),['longshot',dec17.src]]);
    const digest=t.mock.method(crypto.subtle,'digest',async(_,bytes)=>
      Uint8Array.from(Buffer.from(fixtures.get(new TextDecoder().decode(bytes))||'00','hex')).buffer);
    const items=releaseSections(release).map(key=>({key,text:key}));
    assert.equal(await airframeCache(items.slice().reverse()),release.hash);
    for(const {key} of items){
      assert.equal(await airframeCache(items.filter(i=>i.key!==key)),'',key);
      assert.equal(await airframeCache(items.map(i=>i.key===key?{...i,text:key+' edit'}:i)),'');
    }
    for(const key of Object.keys(dec16))
      assert.equal(await airframeCache(items.map(i=>i.key===key?{...i,text:'old '+key}:i)),'',key);
    // The 17 Dec release's ten documents (these nine and Longshot's) open no complete release.
    assert.equal(await airframeCache([...items,{key:'longshot',text:'longshot'}]),'');
    // The three-section airframe: this release's sources open its cache; the 16 Dec ones none.
    const airframe=items.filter(i=>Object.hasOwn(release.airframe,i.key));
    assert.equal(await airframeCache(airframe),release.airframeCache.hash);
    assert.equal(await airframeCache(airframe.map(i=>({...i,text:'old '+i.key}))),'');
    assert.equal(await airframeCache(airframe.filter(i=>i.key!=='landing-gear')),'','no frame-and-mounts pair');
    digest.mock.restore();
  }
  assert.equal(fullHash,releases.at(-1).hash);
  // The 17 Dec release is no complete release here: its download is the newest one's.
  assert.ok(!isFullRelease(dec17.hash));
  assert.equal(aircraftDownload(dec17.hash),aircraftDownload());
  assert.ok(aircraftDownload().includes('/sha256/'+fullHash+'?'));
  assert.equal(aircraftMegabytes(dec17.hash),83);
});
test('published overview layers: one per section, hash-pinned, decoded with every body and valid picking ranges',async()=>{
  assert.deepEqual(names,CARIBOU_SECTIONS);
  // Bodies and boxes by release.
  const expected={'59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa':[21822,0]};
  assert.deepEqual(releases.map(r=>r.hash),Object.keys(expected));
  const sources=new Set(releases.flatMap(r=>Object.values(r.airframe).map(a=>a.src)));
  assert.equal(pins.length,sources.size,'a display pin for each published airframe source only');
  const listed=new Set();
  for(const release of releases){
    const [total,boxes]=expected[release.hash];
    const airframe=Object.entries(release.airframe).map(([name,{src}])=>pins.find(p=>p.name===name&&p.src===src));
    assert.ok(airframe.every(Boolean));
    // Every section of the release has its layer, made from exactly that section's source.
    assert.deepEqual(Object.keys(release.overview),releaseSections(release));
    const counts={...Object.fromEntries(airframe.map(p=>[p.name,p.count])),
      ...Object.fromEntries(Object.entries(release.details).map(([k,d])=>[k,d.count]))};
    let count=0,approx=0;
    for(const [key,p] of Object.entries(release.overview)){
      assert.equal(p.src,(release.airframe[key]??release.details[key]).src,key);
      assert.equal(p.count,counts[key],key);
      listed.add(p.preview+'.bin');
      const data=readFileSync(new URL('../../../public/cad/pt15/'+p.preview+'.bin',import.meta.url));
      assert.equal(data.length,p.bytes);
      assert.equal(createHash('sha256').update(data).digest('hex'),p.preview);
      const raw=gunzipSync(data);
      assert.equal(raw.length,p.inflated);
      const batch=await decodeOverview(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),p,key);
      const {rows,positions,normals,index,origin,step}=batch;
      assert.equal(rows.length,p.count);
      assert.equal(new Set(rows.map(r=>r[0])).size,p.count,key+' names are unique');
      assert.equal(rows.at(-1)[1],index.length);
      for(let j=0;j<rows.length;j++)assert.ok(rows[j][0]&&rows[j][1]%3===0&&rows[j][1]>(rows[j-1]?.[1]??0));
      assert.equal(normals.length,positions.length);
      const vertices=positions.length/3;
      for(let j=0;j<index.length;j++)if(index[j]>=vertices)assert.fail(key+' index out of range');
      // Steps of under 0.075 mm from the section's centre; the aircraft is under 5 m across.
      assert.ok(step>0&&step<0.075,key+' step '+step);
      for(let j=0;j<positions.length;j++)if(!(Math.abs(origin[j%3]+positions[j]*step)<2500))assert.fail(key+' vertex outside the aircraft');
      count+=rows.length;approx+=rows.filter(r=>r[2]===1).length;
    }
    assert.equal(count,total);assert.equal(approx,boxes);assert.equal(count,release.parts);
  }
  // Nothing else is published beside them: Longshot's layer went with the 17 Dec release.
  assert.ok(!listed.has(dec17.layer+'.bin'));
  assert.deepEqual(readdirSync(new URL('../../../public/cad/pt15/',import.meta.url)).sort(),[...listed].sort());
});
test('an overview layer that does not match its pin is refused',async()=>{
  const [key,p]=Object.entries(releases[0].overview).find(([k])=>k==='sensors');
  const raw=gunzipSync(readFileSync(new URL('../../../public/cad/pt15/'+p.preview+'.bin',import.meta.url)));
  const copy=()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length);
  for(const pin of [{...p,src:'0'.repeat(64)},{...p,count:p.count+1},{...p,approx:p.approx+1}])
    await assert.rejects(decodeOverview(copy(),pin,key),/Invalid overview/);
  // A changed header (an index past its part) and a cut-off file fail too.
  const len=raw.readUInt32LE(0),header=JSON.parse(raw.subarray(4,4+len));
  header.parts[0][0]=1;
  const text=Buffer.from(JSON.stringify(header));
  const changed=Buffer.concat([Buffer.alloc(4),text,Buffer.alloc(-text.length&3),raw.subarray(4+Math.ceil(len/4)*4)]);
  changed.writeUInt32LE(text.length);
  await assert.rejects(decodeOverview(changed.buffer.slice(changed.byteOffset,changed.byteOffset+changed.length),p,key),/Invalid overview/);
  await assert.rejects(decodeOverview(copy().slice(0,raw.length-4),p,key),/Invalid overview/);
});
test('one snapshot, including all native records; no cross-section or cross-revision substitutions',async()=>{
  const project='caribou';
  const reader=(tamper,includeFrame=true)=>publicReads(async(action,args)=>{
    if(action==='list')return {base_sha:sha,designs:names.map(name=>({name}))};
    const f=imported(args.name);
    return {sha:tamper==='commit'&&args.name==='sensors'?'b'.repeat(40):sha,
      document:JSON.stringify({features:[args.name==='power'&&tamper==='record'?imported('sensors'):f]})};
  },{includeFrame});
  assert.equal((await reader()('list',{project})).designs.length,9);
  assert.equal((await reader('',false)('list',{project})).designs.length,1);
  for(const mode of ['commit','record'])await assert.rejects(reader(mode)('list',{project}),/temporarily/);
  for(const key of names)for(const name of names)assert.equal(matchesSection(key,imported(name)),key===name);
  // A revision that still has section 10, Longshot (on the 17 Dec release): its nine other sections;
  // Longshot is never read, and asking for it is refused.
  const asked=[];
  const old=publicReads(async(action,args)=>{
    if(action==='list')return {base_sha:sha,designs:[...names,'longshot'].map(name=>({name}))};
    asked.push(args.name);
    return {sha,document:JSON.stringify({features:[imported(args.name)]})};
  },{includeFrame:true});
  assert.deepEqual((await old('list',{project})).designs.map(d=>d.name),names);
  await assert.rejects(old('read',{project,name:'longshot',sha}),/Section unavailable/);
  assert.deepEqual(asked.sort(),names.slice().sort());
});
test('reject missing geometry before reading any ZIP members',async()=>{
  for(const {hash} of releases)
    await assert.rejects(aircraftPackage(undefined,async url=>{
      assert.ok(url.endsWith(hash));return new Response('incomplete');
    },[],hash),/incomplete/);
  for(const hash of ['0'.repeat(64),dec17.hash])
    await assert.rejects(aircraftPackage(undefined,async()=>assert.fail('fetched'),[],hash),/published release/);
});

test('a section requests the pinned byte range only; corrupt compressed bytes fail closed',async()=>{
  // Each native section reads its own record's byte range in the release that holds it.
  const [dec18]=releases;
  for(const key of Object.keys(dec18.details))
    assert.equal(detailRelease(key,dec18.details[key].records).release,dec18,key);
  for(const [key,release] of [['sensors',dec18],['power',dec18],['fasteners',dec18]]){
    const p=release.details[key];
    const feature={...imported(key),records_blob:'blobs/'+p.records+'.records',id:1};
    const text=JSON.stringify({format:'solidcraft/92',params:[],features:[feature]});
    await assert.rejects(aircraftPackage({key,text},async(url,options)=>{
      assert.ok(url.endsWith(release.hash));
      assert.equal(options.headers.Range,'bytes='+p.start+'-'+(p.start+p.length-1));
      return new Response(new Uint8Array(p.length),{status:206});
    }),/damaged/);
  }
  // The 16 Dec Power record (dropped 18 Dec) is not a published section: refused before any download.
  const doc=feature=>JSON.stringify({format:'solidcraft/92',params:[],features:[{...feature,id:1}]});
  const old={...imported('power'),records_blob:'blobs/2b4fac92c3705147bbe4e0805e7a0ce5e71f826cce92e63e53ae639a4365253b.records'};
  await assert.rejects(aircraftPackage({key:'power',text:doc(old)},async()=>assert.fail('fetched')),/replacement imports/);
  // Nor is the 17 Dec release's Longshot record, as Longshot or in another section's place.
  const longshot={...imported('sensors'),records_blob:'blobs/'+dec17.records+'.records'};
  assert.equal(detailRelease('longshot',dec17.records),undefined);
  await assert.rejects(aircraftPackage({key:'longshot',text:doc(longshot)},async()=>assert.fail('fetched')),
    /supported Caribou section/);
  await assert.rejects(aircraftPackage({key:'sensors',text:doc(longshot)},async()=>assert.fail('fetched')),/replacement imports/);
});
