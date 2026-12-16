// Public Caribou only. A snapshot is usable only when its sections are present
// at the same commit. Never cache OAuth sessions, proposals or review verdicts.
const pins = new Map([
  ['frame','c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286'],
  ['mounts-and-guides','4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106'],
  ['landing-gear','83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f']
]);
function verify(name,document) {
  const imports=JSON.parse(document).features.filter(f=>f.type==='import');
  if(!pins.has(name) || imports.length!==1 || imports[0].step_blob!=='blobs/'+pins.get(name)+'.step')
    throw Error('Unrecognized section. Review it on GitHub.');
}

export function publicReads(call,{includeFrame=false,now=Date.now}={}) {
  const pending=new Map(), documents=new Map();
  let latest, retryAt=0, count=0, start=now();
  const allowed=name=>pins.has(name) && (includeFrame || name==='mounts-and-guides');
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
      while(documents.size>8)documents.delete(documents.keys().next().value);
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
      // Old commits have no landing gear. Never mix sections from different commits.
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
