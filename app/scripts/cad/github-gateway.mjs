// Same-origin Node sidecar. Route /api/cad/github/* here, not to Vite.
// Read-only by default. No client-supplied GitHub token; dual publication is explicitly configured.
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {configuredPublisher} from './publishing.mjs';
import {githubCad} from './github.mjs';
import {GITHUB_PROJECTS} from './lib.mjs';

const prefix='/api/cad/github/';
const cookie='__Host-arrow-cad';
const nonce=()=>randomBytes(32).toString('base64url');
const json=(res,status,value)=>{
  res.writeHead(status,{'Content-Type':'application/json'});
  res.end(JSON.stringify(value));
};
// The public reader's answers (a section document is up to 2 MB of JSON; gzip makes it about 14 times
// smaller), gzipped for a browser that accepts it. Only these: nothing secret or tied to a session.
const shared=(req,res,value)=>{
  const body=JSON.stringify(value);
  if(body.length<1024 || !/\bgzip\b/.test(String(req.headers['accept-encoding']||'')))return json(res,200,value);
  const data=gzipSync(body,{level:6});
  res.writeHead(200,{'Content-Type':'application/json','Content-Encoding':'gzip','Content-Length':data.length,Vary:'Accept-Encoding'});
  res.end(data);
};
const redirect=(res,url)=>{res.writeHead(303,{Location:url});res.end();};
// Writes need the session's token and the account the person confirmed on the page.
const WRITES=['propose','discuss','submit-fork'];
const ROUTES=['verify-fork','list','read','review','status',...WRITES];
// Handled by the publisher (publishing.mjs), which also reads the Arrow sign-in.
const PUBLISHING=['publish-options','publish','check','accept-cla'];
const BLOCKED='This GitHub account can’t use Arrow’s Shared CAD.';
// In memory, one replica: GitHub sign-ins waiting for GitHub's answer, signed-in sessions in all, and
// the signed-in sessions one GitHub account may hold (its oldest ends when it signs in again).
const PENDING_SIGN_INS=1000, SIGNED_SESSIONS=2000, SESSIONS_PER_ACCOUNT=5;
// Sign-in returns to the same CAD page (e.g. ?pr=12), never to another path or origin.
const back=(project,path)=>typeof path==='string' && path.length<=200 &&
  new RegExp('^/'+project+'/overview/cad(\\?[A-Za-z0-9&=._-]{1,160})?$').test(path) ? path : '/'+project+'/overview/cad';

// blocked: actors ("github:<id>", publishing.mjs actorList) refused on every route, from sign-in on.
// images: the publisher's image host (review-images.mjs imageHost); with it, a comment or review can
// carry up to 5 images, re-encoded and stored in Arrow's submissions fork before anything is posted.
export function githubGateway({origin,clientId,secret,fetchImpl=globalThis.fetch,allowedUsers,personalFork=false,publish,projects=GITHUB_PROJECTS,reviewers,reader,pilot=false,blocked=new Set(),images=null}) {
  const configured=!!(clientId && secret);
  if(!origin || new URL(origin).origin!==origin || configured && !origin.startsWith('https://'))
    throw Error('Configure the precise public origin (HTTPS required for sign-in).');
  const callback=origin+prefix+'callback';
  const sessions=new Map();
  if(allowedUsers && (!configured || !(allowedUsers instanceof Set) || !allowedUsers.size))
    throw Error('Preview requires configured sign-in and an explicit user allowlist.');
  function currentSession(req){
    const sid=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
    if(sessions.get(sid)?.until<=Date.now())sessions.delete(sid);
    return {sid,current:sessions.get(sid)};
  }
  // A sign-in still on its way to GitHub (state and verifier) costs nothing to start, so anyone can
  // start thousands of them: they wait in a line of their own, and the oldest makes room for a new one
  // (a person comes back from GitHub within minutes). A signed-in session needs a GitHub account: each
  // account keeps its newest few, so filling the table takes hundreds of accounts, never one script,
  // and a flood of either kind never blocks or signs out anyone else.
  function session(res,old,entry,seconds){
    sessions.delete(old);
    const now=Date.now();
    for(const [key,s] of sessions) if(s.until<=now) sessions.delete(key);
    const sid=nonce();
    if(seconds) {
      const owner=s=>s.login===undefined ? null : s.id===undefined ? 'login:'+s.login : 'github:'+s.id;
      const mine=owner(entry);
      const same=[...sessions].filter(([,s])=>owner(s)===mine);
      const keep=mine===null ? PENDING_SIGN_INS : SESSIONS_PER_ACCOUNT;
      for(const [key] of same.slice(0,Math.max(0,same.length-keep+1))) sessions.delete(key);
      if(mine!==null && [...sessions.values()].filter(s=>owner(s)!==null).length>=SIGNED_SESSIONS)
        throw Error('Too many sessions');
      sessions.set(sid,{...entry,until:now+seconds*1000});
    }
    res.setHeader('Set-Cookie',cookie+'='+sid+'; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Lax; Path=/');
  }
  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const url=new URL(req.url,origin);
      if(url.origin!==origin || !url.pathname.startsWith(prefix)) return json(res,404,{error:'Not found'});
      const route=url.pathname.slice(prefix.length);
      const {sid,current}=currentSession(req);
      if(current?.id!==undefined && blocked.has('github:'+current.id)){
        // Blocked after signing in: end the session and refuse the request.
        session(res,sid,null,0);
        return json(res,403,{error:BLOCKED});
      }
      if(req.method==='GET' && route==='callback' && configured) {
        const code=url.searchParams.get('code');
        if(!current?.state || url.searchParams.get('state')!==current.state || !code)
          return json(res,403,{error:'GitHub connection expired or declined. Return to Shared CAD to retry.'});
        sessions.delete(sid);
        const r=await fetchImpl('https://github.com/login/oauth/access_token',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
          headers:{Accept:'application/json','Content-Type':'application/json'},
          body:JSON.stringify({client_id:clientId,client_secret:secret,code,redirect_uri:callback,code_verifier:current.verifier})
        });
        const token=r.ok && (await r.json()).access_token;
        if(typeof token!=='string'||!token)throw Error('Authorization declined');
        const {login,id}=await githubCad({token,fetchImpl}).identity();
        if(blocked.has('github:'+id)){
          session(res,sid,null,0);
          return json(res,403,{error:BLOCKED});
        }
        if(allowedUsers && !allowedUsers.has(String(id))){
          if(current.project==='caribou' && reviewers?.until>Date.now() && reviewers.ids.includes(String(id))){
            // Invitation only. Keep neither the access token nor any publishing identity.
            const remaining=Math.floor((reviewers.until-Date.now())/1000);
            if(remaining>0){
              session(res,sid,{login,reviewer:true},Math.min(3600,remaining));
              return redirect(res,origin+'/#'+back(current.project,current.back));
            }
          }
          session(res,sid,null,0);
          return json(res,403,{error:'This preview is invitation only. Check the GitHub account and return to Shared CAD.'});
        }
        session(res,sid,{token,login,id},3600);
        return redirect(res,origin+'/#'+back(current.project,current.back));
      }
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']?.split(';')[0]!=='application/json')
        return json(res,403,{error:'Use the Arrow CAD page.'});
      let size=0;const parts=[];
      for await(const part of req) {
        size+=part.length;
        if(size>18*1024*1024)return json(res,413,{error:'Request too large'});
        parts.push(part);
      }
      const args=JSON.parse(Buffer.concat(parts).toString());
      if(GITHUB_PROJECTS.includes(args?.project) && !projects.includes(args.project))
        return json(res,403,{error:'This project is not enabled for Shared CAD.'});
      if(allowedUsers && !current?.login && !['session','connect','disconnect'].includes(route))
        return json(res,401,{error:'Sign in to the private preview again.'});
      // Enforce the scope before the publisher sees an actor or acquires a grant.
      if(current?.reviewer){
        if(route==='session')return json(res,200,{configured:false,login:null,reviewer:true});
        if(route!=='disconnect' && (args?.project!=='caribou' || !['list','read','review','status'].includes(route)))
          return json(res,403,{error:'Reviewer access is limited to reading Caribou and editing local drafts.'});
      }
      if(pilot && route==='discuss')return json(res,403,{error:'Discuss this proposal on GitHub during the pilot.'});
      if(publish && PUBLISHING.includes(route)){
        try {
          const result=await publish({route,args,current,auth:req.headers.authorization});
          return json(res,200,result);
        }catch(e){
          return json(res,e.status||400,{error:e.status||e.name==='Error'?String(e.message).slice(0,250):'Check the draft and try again.'});
        }
      }
      if(((personalFork||publish) && route==='propose') ||
          (args?.project==='caribou' && ['verify-fork','submit-fork'].includes(route)))
        return json(res,403,{error:'Use the in-app publication flow for this project.'});
      if(!personalFork && ['verify-fork','submit-fork'].includes(route))return json(res,404,{error:'Unknown operation'});
      if(route==='session')return json(res,200,{configured,login:current?.login||null,...(personalFork?{personalFork:true}:{}),...(publish?{dual:true}:{}),...(pilot?{pilot:true}:{}),
        ...(configured && images && !pilot?{images:true}:{})});
      if(route==='disconnect'){
        session(res,sid,null,0);
        return json(res,200,{ok:true});
      }
      if(route==='connect' && configured) {
        if(!GITHUB_PROJECTS.includes(args.project))return json(res,400,{error:'Unknown project'});
        const state=nonce(),verifier=nonce();
        session(res,sid,{state,verifier,project:args.project,back:back(args.project,args.return)},600);
        const params=new URLSearchParams({client_id:clientId,redirect_uri:callback,state,
          code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
        return json(res,200,{url:'https://github.com/login/oauth/authorize?'+params});
      }
      if(!ROUTES.includes(route))return json(res,404,{error:'Unknown operation'});
      if((WRITES.includes(route) || route==='verify-fork') && (!current?.token||args.confirmLogin!==current.login))
        return json(res,403,{error:'Connect GitHub and confirm the publishing account again.'});
      try {
        if(reader && ['list','read','review','status'].includes(route))
          return shared(req,res,await reader(route,args));
        if(route==='discuss' && args.images!==undefined){
          // Re-encoded (and counted against the person's hourly limit) before any GitHub request;
          // stored only once the pull request checks out, then embedded in the comment.
          if(!images)return json(res,403,{error:'Images can’t be attached on this site. Comment on GitHub to add them.'});
          const files=await images.prepareComment('github:'+current.id,args.images);
          const attach=number=>images.comment(args.project,number,files);
          const result=await githubCad({token:current.token,fetchImpl,attach}).call(route,{...args,images:files.length});
          return json(res,200,result);
        }
        const result=await githubCad({token:current?.token,fetchImpl}).call(route,{...args,images:undefined});
        return json(res,200,result);
      }catch(e){
        if(e.status===401)session(res,sid,null,0);
        return json(res,e.status||400,{error:e.message});
      }
    }catch {return json(res,400,{error:'Request failed. Reconnect GitHub from Shared CAD.'});}
  }
  handle.signedIn=req=>!!currentSession(req).current?.login;
  // The signed-in session a request belongs to (its cookie value), or null: production.mjs gives each
  // one its own request budget. Stays in this process; never sent anywhere.
  handle.sessionOf=req=>{
    const {sid,current}=currentSession(req);
    return current?.login ? sid : null;
  };
  return handle;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {CAD_ORIGIN:origin,CAD_GITHUB_CLIENT_ID:clientId,CAD_GITHUB_CLIENT_SECRET:secret,PORT}=process.env;
  const publish=configuredPublisher(process.env);
  createServer(githubGateway({origin,clientId,secret,publish,images:publish?.images||null})).listen(Number(PORT||4390),'127.0.0.1');
}
