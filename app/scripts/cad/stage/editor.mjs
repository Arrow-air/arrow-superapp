// Static runtime on a separate origin. No access to app credentials or app files.
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {common,plain,serve} from './assets.mjs';
import {engine} from './transfer.mjs';
const {CAD_ORIGIN:origin,CAD_EDITOR_ORIGIN:editorOrigin}=process.env;
if(![origin,editorOrigin].every(o=>new URL(o).origin===o && o.startsWith('https://')) || origin===editorOrigin)
  throw Error('Set two separate HTTPS origins.');
const bridge=readFileSync('/bridge.html','utf8').replace("'https://app.arrowair.com'",JSON.stringify(origin));
const staticEditor=engine('/runtime');

// Only serve the reviewed file, never a URL or digest chosen by the caller.
// Cache the verified bytes once for this process; allow retry on a failed fetch.
const airframeHash='d31dddf584d27dd0b6f6d61eb92e98020679c3ff75799929f921598c69392f67';
let airframe;
async function loadAirframe(){
  const url='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/'+airframeHash;
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!res.ok || Number(res.headers.get('content-length'))!==6534759)throw Error('Airframe unavailable');
  const bytes=Buffer.from(await res.arrayBuffer());
  if(bytes.length!==6534759 || createHash('sha256').update(bytes).digest('hex')!==airframeHash)
    throw Error('Wrong airframe');
  return bytes;
}
createServer((req,res)=>{
  if(!common(req,res,editorOrigin))return;
  res.setHeader('Content-Security-Policy',"frame-ancestors 'self' "+origin+"; connect-src 'self' blob: https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/; base-uri 'none'; object-src 'none'; form-action 'none'");
  if(!['GET','HEAD'].includes(req.method))return plain(res,405);
  const path=req.url.split('?')[0];
  if(path==='/bridge.html' || path==='/app-bridge.html'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(bridge);
  }
  if(path==='/airframe/'+airframeHash+'/Caribou-PT15-Airframe.sc'){
    airframe??=loadAirframe().catch(e=>{airframe=undefined;throw e;});
    airframe.then(bytes=>{
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length});
      res.end(req.method==='HEAD'?undefined:bytes);
    },()=>plain(res,503,'Airframe unavailable'));
    return;
  }
  if(!staticEditor(req,res))serve('/runtime',req.url.split('?')[0],req,res);
}).listen(8081,'0.0.0.0');
