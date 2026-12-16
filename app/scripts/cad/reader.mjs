// Isolated, operator-deployed reader. No write operations, user tokens or
// caller-supplied URLs. The GitHub signing key never enters the superapp.
import {createPrivateKey,sign,timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {githubCad} from './github.mjs';
import {publicReads} from './read-cache.mjs';

const permissions={contents:'read',pull_requests:'read',checks:'read',statuses:'read'};
const repo=1196226257;
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');

export function readerClient(key,fetchImpl=fetch){
  const pem=createPrivateKey(key);
  let current,renewal;
  async function grant(){
    const now=Math.floor(Date.now()/1000);
    const payload=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iat:now-60,exp:now+300,iss:'6240131'});
    const jwt=payload+'.'+sign('RSA-SHA256',Buffer.from(payload),pem).toString('base64url');
    const r=await fetchImpl('https://api.github.com/app/installations/193428694/access_tokens',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+jwt,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'Arrow-CAD-reader'},
      body:JSON.stringify({repository_ids:[repo],permissions})
    });
    if(!r.ok)throw Error('Read grant unavailable.');
    const g=await r.json();
    if(!g.token||g.repositories?.length!==1||g.repositories[0].id!==repo||g.repositories[0].private!==false||
       !(Date.parse(g.expires_at)>Date.now()+120000)||g.permissions?.contents!=='read'||g.permissions.pull_requests!=='read'||
       !Object.entries(g.permissions).every(([k,v])=>v==='read' && (Object.hasOwn(permissions,k)||k==='metadata')))
      throw Error('Unexpected read grant.');
    current={token:g.token,until:Date.parse(g.expires_at)-120000};
    return current;
  }
  async function get(url,opts){
    if(opts.method!=='GET'||!url.startsWith('https://api.github.com/repos/Arrow-air/project-caribou/'))
      throw Error('Read outside the public repository.');
    const r=await fetchImpl(url,{...opts,signal:AbortSignal.timeout(10000)});
    if(r.status===401)current=undefined;
    return r;
  }
  return async(method,args)=>{
    if(!['list','read','review','status'].includes(method)||args?.project!=='caribou')throw Error('Reads only.');
    if(!current||current.until<=Date.now())await (renewal??=grant().finally(()=>{renewal=null;}));
    return githubCad({token:current.token,fetchImpl:get}).call(method,args);
  };
}

export function reader(env) {
  const secret=env.CAD_READER_TOKEN;
  if(!/^[a-f0-9]{64}$/.test(secret||''))throw Error('Missing reader credential.');
  const bearer=Buffer.from('Bearer '+secret);
  const read=publicReads(readerClient(Buffer.from(env.CAD_READ_SIGNING_KEY_B64,'base64')),
    {includeFrame:env.CAD_FRAME_ENABLED==='1'});
  return async (req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    try{
      if(req.method==='GET' && req.url==='/healthz')return send(200,{ready:true});
      const auth=Buffer.from(req.headers.authorization||'');
      if(req.method!=='POST'||req.url!=='/read'||auth.length!==bearer.length||!timingSafeEqual(auth,bearer))return send(404,{});
      const chunks=[];let size=0;
      for await(const c of req){
        if((size+=c.length)>512)return send(413,{});
        chunks.push(c);
      }
      const {method,...args}=JSON.parse(Buffer.concat(chunks).toString());
      send(200,await read(method,args));
    }catch(e){
      const status=[400,404,429,503].includes(e.status)?e.status:400;
      send(status,{error:status===429?'Please try again shortly.':'Cannot open this revision. Refresh the library or review it on GitHub.'});
    }
  };
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  createServer({requestTimeout:15000},reader(process.env)).listen(8082,'0.0.0.0');
