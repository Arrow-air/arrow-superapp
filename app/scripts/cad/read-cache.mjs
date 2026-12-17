// Public Caribou only. A snapshot is usable only when its sections are present
// at the same commit. Never cache OAuth sessions, proposals or review verdicts.
// Each section's import in either complete release: the 16 Dec baseline, then the 17 Dec one
// (Julius's STEP; app src/modules/cad/releases.ts).
const pins = new Map([
  ['frame',['c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286','0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00']],
  ['mounts-and-guides',['4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106','d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1']],
  ['landing-gear',['83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f','71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575']]
]);
// A native record is paired with SolidCraft's empty STEP, never an
// arbitrary external source or a different section's record.
const records=new Map([
  ['propulsion',['502185dc449322b73944ef4c9524c5d4c19bd09ff607f33320ab4e85e83e0906']],
  ['power',['2b4fac92c3705147bbe4e0805e7a0ce5e71f826cce92e63e53ae639a4365253b','9fb80777a14af1102a3b1d2e37c825eb84ddfc2b8518fdecfb0d2691eaab22dd']],
  ['avionics',['facb04c3069a55eccbf6968c662e3b11ad17a377e8bad3c83af81495c2673d1c']],
  ['sensors',['fd1f5f5075a3907c20873aba288f022b824ce56a77716472436d334cf885bbdf']],
  ['harness',['68602eb1b75449730fa102aaf5fa1e0b93bc9983982b0294b66a57531d05dc7a']],
  ['fasteners',['8030edef86f60e10817a89df3b45a1d6924943dff43e97cdbe84ed60edda22f6','c1380d34578b2648d44022ca9a7098c1898b46fa5b8716f196be0b2013088101']],
  ['longshot',['640e92867d07f97334a30c252ec946ed383e3d64fd2d58ae2e2a6ec2b139ba85']],
]);
const empty='blobs/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.step';
function verify(name,document) {
  const imports=JSON.parse(document).features.filter(f=>f.type==='import');
  const [first]=imports;
  if(imports.length!==1 || (records.has(name)
      ? first.step_blob!==empty || !records.get(name).some(h=>first.records_blob==='blobs/'+h+'.records') ||
        first.step!=='' || first.records!=null || !Array.isArray(first.link_faces)
      : !pins.has(name) || !pins.get(name).some(h=>first.step_blob==='blobs/'+h+'.step') || first.records_blob!==undefined))
    throw Error('Unrecognized section. Review it on GitHub.');
}

export function publicReads(call,{includeFrame=false,now=Date.now}={}) {
  const pending=new Map(), documents=new Map();
  let latest, retryAt=0, count=0, start=now();
  const allowed=name=>name==='mounts-and-guides' || (includeFrame && (pins.has(name)||records.has(name)));
  function once(key,work){
    if(!pending.has(key)){
      const job=Promise.resolve().then(work).finally(()=>pending.delete(key));
      pending.set(key,job);
    }
    return pending.get(key);
  }
  // Bound uncached calls, not visitors. A catalogue refresh gets its own budget.
  function budget(){
    if(now()-start>=60000){start=now();count=0;}
    if(++count>8)throw Object.assign(Error('Please try again in a minute.'),{status:429});
  }
  async function read(name,sha,refresh=false){
    if(!allowed(name)||typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha))throw Error('Section unavailable.');
    const key=sha+':'+name;
    if(latest?.list.base_sha===sha && latest.docs.has(name))return latest.docs.get(name);
    if(documents.has(key))return documents.get(key);
    return once(key,async()=>{
      if(!refresh)budget();
      const r=await call('read',{project:'caribou',name,sha});
      if(r.sha!==sha)throw Error('Revision mismatch.');
      verify(name,r.document);
      documents.set(key,r);
      while(documents.size>pins.size+records.size)documents.delete(documents.keys().next().value);
      return r;
    });
  }
  function fallback(){
    if(!latest || now()-latest.time>86400000)
      throw Object.assign(Error('The CAD library is temporarily unavailable. Try again shortly.'),{status:503});
    return {...latest.list,staleAt:latest.time,pulls:[]};
  }
  async function catalogue(){
    if(latest && now()-latest.time<90000)return latest.list;
    if(now()<retryAt)return fallback();
    try{
      const list=await call('list',{project:'caribou'});
      const designs=list.designs.filter(d=>allowed(d.name));
      // Old commits may have just the frame and mounts. Never mix sections from different commits.
      const names=new Set(designs.map(d=>d.name));
      if(names.size!==designs.length || !names.has('mounts-and-guides') || (includeFrame && !names.has('frame')))
        throw Error('Incomplete snapshot.');
      const docs=new Map(await Promise.all(designs.map(async d=>[d.name,await read(d.name,list.base_sha,true)])));
      latest={time:now(),docs,list:{...list,designs,pulls:includeFrame?list.pulls:[]}};
      return latest.list;
    }catch{
      retryAt=now()+30000;
      return fallback();
    }
  }
  return async (method,args)=>{
    if(args?.project!=='caribou')throw Error('Unknown project.');
    if(method==='list')return once('list',catalogue);
    if(method==='read')return read(args.name,args.sha);
    if(!['review','status'].includes(method)||!Number.isSafeInteger(args.number)||args.number<1)throw Error('Unknown review.');
    return once(method+':'+args.number,async()=>{
      budget();
      const r=await call(method,{project:'caribou',number:args.number});
      if(r.number!==args.number)throw Error('Wrong PR returned.');
      if(method==='review'){
        if(!allowed(r.name))throw Error('Section unavailable.');
        verify(r.name,r.before);verify(r.name,r.after);
      }
      return r;
    });
  };
}
