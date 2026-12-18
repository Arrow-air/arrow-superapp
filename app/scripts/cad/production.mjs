// Keep the SPA and CAD gateway on the same origin. App keys are runtime-only.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import serve from 'serve-handler';
import {readFileSync} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {githubGateway} from './github-gateway.mjs';
import {actorList,configuredPublisher,publishingMode} from './publishing.mjs';
import {pin} from './solidcraft.mjs';

// The SolidCraft release this deployment accepts designs from. The daily upgrade reads it to
// confirm a new app build is live, so it is never cached and never rate limited.
export function sendVersion(req,res){
  if(!['GET','HEAD'].includes(req.method)){
    res.writeHead(405,{Allow:'GET, HEAD'});
    return res.end();
  }
  const body=JSON.stringify({solidcraft:pin.version,format:pin.format});
  res.writeHead(200,{
    'Content-Type':'application/json',
    'Content-Length':Buffer.byteLength(body),
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
  });
  res.end(req.method==='HEAD'?undefined:body);
}

// Production never spends the host's anonymous GitHub quota or forwards
// browser credentials to the reader. Only the isolated service holds an app key.
export function relay(secret,fetchImpl=fetch){
  return async(method,args)=>{
    const unavailable=()=>Object.assign(Error('The CAD library is temporarily unavailable. Your local drafts are still here.'),{status:503});
    if(!secret || !['list','read','review','status'].includes(method) || args.project!=='caribou')throw unavailable();
    const query={method,project:'caribou'};
    if(method==='read')Object.assign(query,{name:args.name,sha:args.sha});
    if(method==='review'||method==='status')query.number=args.number;
    let res;
    try {
      res=await fetchImpl('https://cad-reader.arrowair.com/read',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(55000),
        headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
        body:JSON.stringify(query)
      });
    }catch{throw unavailable();}
    if(res.status===429)throw Object.assign(Error('Too many CAD requests. Retry shortly.'),{status:429});
    if(res.status===400)throw Object.assign(Error('Cannot open this revision. Refresh or review it on GitHub.'),{status:400});
    if(!res.ok)throw unavailable();
    try{return await res.json();}catch{throw unavailable();}
  };
}

// CAD requests a minute: `anonymous` shared by everyone without a GitHub session (this server doesn't
// see client addresses), and `perSession` for each signed-in GitHub session on its own, so a flood of
// anonymous requests can't lock contributors out of checking and proposing. Per-address limits
// belong at the edge. allow(session) is true while the request fits.
export function requestLimits({anonymous=300,perSession=120,now=Date.now}={}){
  let minute=0, calls=0;
  const sessions=new Map();
  return session=>{
    const at=Math.floor(now()/60000);
    if(minute!==at){minute=at;calls=0;sessions.clear();}
    if(!session)return ++calls<=anonymous;
    const used=(sessions.get(session)||0)+1;
    sessions.set(session,used);
    return used<=perSession;
  };
}

// The app's own scripts and styles (Vite's hashed files in dist/assets), gzipped once each for a browser
// that accepts it: the main script is 1.8 MB as it is and about a third of that gzipped. Same headers
// as serve-handler gives them otherwise; everything else is served as before.
const SCRIPT_TYPES={'.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
export function compressedAssets(headers){
  const kept=new Map();
  return async(req,res)=>{
    const name=/^\/assets\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(js|css))$/.exec(req.url.split('?')[0]);
    if(!name || !['GET','HEAD'].includes(req.method) || !/\bgzip\b/.test(String(req.headers['accept-encoding']||'')))return false;
    const file=join(process.cwd(),'dist','assets',name[1]);
    const info=await stat(file).catch(()=>null);
    if(!info?.isFile())return false;
    const key=name[1]+'\0'+info.size+'\0'+info.mtimeMs;
    let data=kept.get(key);
    if(!data){data=gzipSync(await readFile(file),{level:9});kept.set(key,data);}
    res.writeHead(200,{...headers,'Content-Type':SCRIPT_TYPES['.'+name[2]],'Content-Encoding':'gzip',
      'Content-Length':data.length,Vary:'Accept-Encoding','Last-Modified':info.mtime.toUTCString()});
    res.end(req.method==='HEAD'?undefined:data);
    return true;
  };
}

export function production(env) {
  const staticConfig=JSON.parse(readFileSync(new URL('../../public/serve.json',import.meta.url),'utf8'));
  const assets=compressedAssets(Object.fromEntries(
    (staticConfig.headers.find(h=>h.source==='**')?.headers||[]).map(({key,value})=>[key,value])));
  const origin='https://app.arrowair.com';
  const reader=relay(env.CAD_READER_TOKEN);
  const publish=configuredPublisher(env,{read:reader});
  // CAD_PUBLISHING: 'pilot', 'open' or unset (read-only); CAD_BLOCKED_ACTORS applies in every mode.
  // Comment images use the publisher's image host (Arrow's installation on the submissions fork).
  const gateway=githubGateway({origin,publish,reader,pilot:publishingMode(env.CAD_PUBLISHING)==='pilot',projects:['caribou'],
    blocked:actorList(env.CAD_BLOCKED_ACTORS),clientId:publish && env.CAD_GITHUB_CLIENT_ID,secret:publish && env.CAD_GITHUB_CLIENT_SECRET,
    images:publish?.images||null});
  const allow=requestLimits();
  return async (req,res)=>{
    try {
      if (req.url.split('?')[0]==='/api/cad/version') return sendVersion(req,res);
      if (req.url.startsWith('/api/cad/')) {
        if(!allow(gateway.sessionOf?.(req))){res.writeHead(429);return res.end();}
        return await gateway(req,res);
      }
      if(await assets(req,res))return;
      await serve(req,res,{...staticConfig,public:'dist',directoryListing:false,rewrites:[{source:'**',destination:'/index.html'}]});
    }catch{
      if(!res.headersSent)res.writeHead(500);
      res.end();
    }
  };
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  createServer({requestTimeout:45000},production(process.env)).listen(Number(process.env.PORT||3000),'0.0.0.0');
