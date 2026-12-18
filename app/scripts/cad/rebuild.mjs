// A passing report is a short-lived server-side receipt, not a browser assertion.
// The worker is isolated from GitHub, Arrow auth and the public app server.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {CARIBOU_SECTIONS, sameGeometry} from './lib.mjs';
import {layoutChanges} from './placements.mjs';
import {pinnedOrNewer} from './solidcraft.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status})};

export function rebuildGate({token,read,fetchImpl=fetch,now=Date.now}) {
  const receipts=new Map(),active=new Set();
  const id=(actor,a)=>digest(JSON.stringify([actor,a.name,a.base_sha,digest(a.document)]));
  const ttl=15*60*1000;
  function validate(a){
    // A section that isn't on main yet (the landing gear before Caribou #79) fails the base read below.
    if(a.project!=='caribou'||!CARIBOU_SECTIONS.includes(a.name)||
       typeof a.base_sha!=='string'||!/^[a-f0-9]{40}$/.test(a.base_sha)||
       typeof a.document!=='string'||!a.document.isWellFormed()||Buffer.byteLength(a.document)>2*1024*1024)
      fail('Choose an existing Caribou section up to 2 MiB.');
  }
  function receipt(actor,args){
    validate(args);
    const result=receipts.get(id(actor,args));
    if(!result || result.until<=now())fail('Check this exact draft again before publishing.',409);
    return result;
  }
  async function check(actor,args){
    validate(args);
    if(!token||!read)fail('Geometry checks are offline. Download a copy and try later.',503);
    if(active.size)fail('Checker busy. Try again shortly.',429);
    active.add(actor);
    try{
      const {name,base_sha:sha,document}=args;
      const listing=await read('list',{project:'caribou'});
      if(listing.staleAt || listing.base_sha!==sha)fail('Main has moved or is unavailable. Refresh the library.',409);
      const base=await read('read',{project:'caribou',name,sha});
      if(base.sha!==sha||base.document===document)fail('Check the base revision and make an edit first.');
      sameGeometry(base.document,document);
      const a=JSON.parse(base.document),b=JSON.parse(document);
      if(!isDeepStrictEqual(a.features[0],b.features[0]))
        fail('Keep the original import. Add parts, features and moves on top of it.');
      // Imported parts stay as they are; new parts, placements and moves as placements.mjs allows.
      try{layoutChanges(a,b);}catch(e){fail(e.message);}
      if(isDeepStrictEqual(a,b))fail('Make a design change before checking.');
      let res;
      try{
        res=await fetchImpl('https://cad-check.arrowair.com/rebuild/'+name,{
          method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:document,signal:AbortSignal.timeout(name==='power'?190000:65000)
        });
      }catch{fail('Geometry check unavailable. Nothing was published.',503)}
      if(res.status===422){
        const {error}=await res.json().catch(()=>({}));
        fail(/^Feature \d+ failed to rebuild\. Check its references in SolidCraft\.$/.test(error)?error:'SolidCraft could not rebuild every feature and solid. Open the draft and check the timeline.');
      }
      if(!res.ok)fail('Geometry checker unavailable. Nothing was published.',503);
      const r=await res.json().catch(()=>null);
      // The checker runs the pinned SolidCraft, or the next one while a daily upgrade rolls out. Its
      // volume_mm3 is of the bodies it measured: none for a record section's draft that only moves parts.
      if(!r||!pinnedOrNewer(r.version)||r.section!==name||r.sha256!==digest(document)||
         r.features!==b.features.length||!Number.isSafeInteger(r.bodies)||r.bodies<1||r.bodies>(b.features[0].records_blob?16384:512)||
         !(Number.isFinite(r.volume_mm3)&&r.volume_mm3>=0)||!Number.isSafeInteger(r.warnings)||r.warnings<0)
        fail('The check result did not match your draft. Nothing was published.',502);
      const result={version:r.version,sha256:r.sha256,features:r.features,bodies:r.bodies,
        warnings:r.warnings,volume_mm3:r.volume_mm3,until:now()+ttl};
      receipts.set(id(actor,args),result);
      while(receipts.size>256)receipts.delete(receipts.keys().next().value);
      return result;
    }finally{active.delete(actor)}
  }
  return {receipt,check};
}
