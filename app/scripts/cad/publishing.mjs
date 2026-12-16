// The only repositories the hosted publisher accepts. IDs, owners and destinations
// are not supplied by a draft. This module is not imported by the browser or MCP.
import {createHash, createPrivateKey, sign} from 'node:crypto';
import {githubCad} from './github.mjs';
import {rebuildGate} from './rebuild.mjs';

const app=6240131, org=95196043, installation=193428694;
const projects=new Map([
  ['caribou',{source:1196226257,fork:1498818175}],
  ['quiver',{source:899092559,fork:1498783466}],
  ['longshot',{source:1205681800,fork:1498783591}],
]);
const fail=(error,status=403)=>{throw Object.assign(new Error(error),{status})};
const digest=x=>createHash('sha256').update(x).digest('hex');
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const url='https://api.github.com';
const options=(token,method='GET')=>({method,redirect:'error',signal:AbortSignal.timeout(16000),
  headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'Arrow-Shared-CAD','X-GitHub-Api-Version':'2022-11-28'}});

async function json(fetchImpl,path,opts,missing=false){
  let r;
  try{r=await fetchImpl(url+path,opts);}catch{fail('GitHub did not respond. Check your connection.',503)}
  if(missing&&r.status===404)return null;
  if(!r.ok)fail('Cannot verify GitHub access. Check the installation and reconnect.',r.status===429?429:403);
  try{return await r.json()}catch{fail('Unexpected GitHub response.',502)}
}

// Issue separate, short-lived grants. No contents write permission on upstream,
// no access to other projects or personal installations. Revoke on completion.
export function installationGrants(key,fetchImpl=globalThis.fetch){
  const pem=createPrivateKey(key);
  if(pem.asymmetricKeyType!=='rsa')throw Error('Expected a GitHub App signing key.');
  return async (project,side,work)=>{
    const ids=projects.get(project);
    if(!ids||!['source','fork'].includes(side))fail('Unknown project or role.');
    const permissions=side==='fork'?{contents:'write'}:{contents:'read',pull_requests:'write'};
    const now=Math.floor(Date.now()/1000);
    const payload=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iat:now-60,exp:now+300,iss:String(app)});
    const jwt=payload+'.'+sign('RSA-SHA256',Buffer.from(payload),pem).toString('base64url');
    const req=options(jwt,'POST');req.headers['Content-Type']='application/json';
    req.body=JSON.stringify({repository_ids:[ids[side]],permissions});
    const grant=await json(fetchImpl,'/app/installations/'+installation+'/access_tokens',req);
    if(!grant?.token)fail('Arrow publishing is unavailable.');
    try{
      if(!Array.isArray(grant.repositories)||grant.repositories.length!==1||
          grant.repositories[0].id!==ids[side]||grant.repositories[0].private!==false||
          !Object.entries(permissions).every(([k,v])=>grant.permissions?.[k]===v)||
          !Object.entries(grant.permissions).every(([k,v])=>permissions[k]===v||(k==='metadata'&&v==='read')))
        fail('Unexpected repository grant. Publishing stopped.');
      return await work(grant.token);
    }finally{
      await fetchImpl(url+'/installation/token',options(grant.token,'DELETE')).catch(()=>{});
    }
  };
}

// For the normal superapp: authenticate the access token with GoTrue, and require
// the matching workspace member via RLS. No service role, cookies or email in a PR.
export function arrowIdentity(origin,anon,fetchImpl=globalThis.fetch){
  if(!origin||!anon||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('Expected Arrow auth origin and publishable key.');
  return async auth=>{
    if(!auth)return null;
    if(!/^Bearer [a-zA-Z0-9._-]{40,8192}$/.test(auth))fail('Sign in to Arrow again.');
    const read=async path=>{
      const r=await fetchImpl(origin+path,{headers:{apikey:anon,Authorization:auth},redirect:'error',signal:AbortSignal.timeout(12000)});
      if(!r.ok)fail('Sign in to Arrow again.');
      return r.json();
    };
    const user=await read('/auth/v1/user');
    if(!/^[a-f0-9-]{36}$/.test(user?.id)||user.is_anonymous||user.role!=='authenticated')fail('Sign in to Arrow again.');
    const rows=await read('/rest/v1/sa_members?select=user_id&user_id=eq.'+user.id+'&limit=1');
    if(rows?.[0]?.user_id!==user.id)fail('Join Arrow before publishing.');
    const tag=digest('arrow-cad/member/'+user.id).slice(0,16);
    return {id:'member:'+tag,label:'Arrow member '+tag};
  };
}

export function publisher({grants,member,gate,pilot,preview=false,fetchImpl=globalThis.fetch}={}){
  const limits=new Map(),active=new Set();
  function limit(id){
    const now=Date.now();
    for(const [key,slot] of limits)if(slot.until<=now)limits.delete(key);
    const slot=limits.get(id)||{n:0,until:now+3600000};
    if(++slot.n>10||(!limits.has(id)&&limits.size>=5000))fail('Submission limit reached. Try later.',429);
    limits.set(id,slot);
  }
  async function personal(current,project){
    if(!current?.token)return {state:'connect'};
    const {login,id,token}=current;
    const gh=path=>json(fetchImpl,path,options(token),true);
    const repo=login+'/project-'+project;
    const fork=await gh('/repos/'+repo);
    if(!fork)return {state:'create'};
    if(!fork.fork||fork.private!==false||fork.parent?.id!==projects.get(project).source||
        fork.full_name!==repo||fork.owner?.id!==id||fork.owner?.login!==login||!Number.isSafeInteger(fork.id))
      return {state:'conflict'};
    const installs=await gh('/user/installations?per_page=100');
    const match=installs?.installations?.find(i=>i.app_id===app&&i.account?.id===id&&i.account?.type==='User');
    if(!match||!Number.isSafeInteger(match.id))return {state:'install'};
    const link='https://github.com/settings/installations/'+match.id;
    if(match.suspended_at||match.permissions?.contents!=='write')return {state:'install',link};
    if(match.repository_selection!=='all'){
      const selected=await gh('/user/installations/'+match.id+'/repositories?per_page=100');
      if(!selected?.repositories?.some(r=>r.id===fork.id&&r.full_name===repo))return {state:'install',link};
    }
    return {state:'ready',repo,id:fork.id};
  }
  return async function publish({route,args,current,auth}){
    const project=args.project,ids=projects.get(project);
    if(!ids)fail('Shared publishing is not enabled for this project.');
    const previewUser=preview&&current?.login&&Number.isSafeInteger(current.id)?
      {id:'github:'+current.id,label:'GitHub @'+current.login}:null;
    const identity=preview?previewUser:member&&await member(auth);
    const actor=identity && (!pilot || pilot.has(identity.id))?identity:null;
    const permitted=!pilot||pilot.has('github:'+current?.id);
    const managed='Arrow-air/cad-submissions-'+project;
    if(route==='publish-options'){
      const own=current?.login&&!permitted?{state:'restricted'}:await personal(current,project).catch(()=>({state:'unavailable'}));
      return {managed:!grants?'disabled':actor?'ready':identity?'restricted':'sign-in',credit:actor?.label||null,
        pilot:!!pilot,checkRequired:project==='caribou',
        repo:managed,personal:own,login:current?.login||null};
    }
    const {mode,name,base_sha,document,title,body='',confirm}=args;
    if(!['publish','check'].includes(route)||!['managed','personal'].includes(mode)||confirm?.public!==(route==='publish')||
      confirm.mode!==mode||confirm.project!==project||confirm.base!==base_sha||confirm.name!==name||
      typeof document!=='string'||typeof title!=='string'||typeof body!=='string')fail('Review and confirm this public proposal first.');
    const bot=mode==='managed';
    const login=current?.login;
    if(bot&&(!actor||!grants||confirm.credit!==actor.label||confirm.repo!==managed))fail('Reconnect to Arrow and review the publishing identity.');
    if(!bot&&(!permitted||!current?.token||!Number.isSafeInteger(current.id)||confirm.credit!==login||confirm.repo!==login+'/project-'+project))
      fail('Reconnect GitHub and confirm your fork.');
    const id=bot?actor.id:'github:'+current.id;
    const lock=project+':'+id;
    if(active.has(lock))fail('Submission in progress. Check the PR list.',409);
    limit(id);active.add(lock);
    try{
      if(project==='caribou'){
        if(!gate)fail('Geometry checks are not configured. Nothing was published.',503);
        if(route==='check'){
          if(!bot&&(await personal(current,project)).state!=='ready')fail('Check access to your selected fork.');
          return await gate.check(id,args);
        }
        gate.receipt(id,args);
      }else if(route!=='publish')fail('Unsupported check.');
      const send=(token,publication)=>githubCad({token,publication,fetchImpl}).call('propose',
        {project,name,base_sha,document,title,body,confirmLogin:bot?undefined:login});
      if(!bot){
        const own=await personal(current,project);
        if(own.state!=='ready'||own.repo!==confirm.repo)fail('Grant access to your selected fork and check again.');
        return await send(current.token,{owner:login,repo:own.repo,id:own.id,source:ids.source,ownerId:current.id});
      }
      return await grants(project,'source',source=>grants(project,'fork',forkToken=>send(source,{
        owner:'Arrow-air',repo:managed,id:ids.fork,ownerId:org,source:ids.source,forkToken,actor:id,credit:actor.label
      })));
    }finally{active.delete(lock)}
  };
}

export function configuredPublisher(env,{preview=false,read}={}){
  if(!['dual','pilot'].includes(env.CAD_PUBLISHING))return;
  const pilot=env.CAD_PUBLISHING==='pilot'?new Set((env.CAD_PILOT_ACTORS||'').split(',').filter(v=>/^(?:github:[1-9]\d*|member:[0-9a-f]{16})$/.test(v))):null;
  if(pilot && !pilot.size)return;
  const grants=env.CAD_APP_KEY_B64?installationGrants(Buffer.from(env.CAD_APP_KEY_B64,'base64')):undefined;
  const member=!preview&&env.CAD_ARROW_AUTH_URL?arrowIdentity(env.CAD_ARROW_AUTH_URL,env.CAD_ARROW_ANON_KEY):undefined;
  if(grants&&!preview&&!member)throw Error('Arrow authentication required for managed publishing.');
  const gate=env.CAD_CHECK_TOKEN&&read?rebuildGate({token:env.CAD_CHECK_TOKEN,read}):null;
  if(!preview && !gate)return;
  return publisher({grants,member,preview,gate,pilot});
}
