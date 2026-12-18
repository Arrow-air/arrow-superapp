// Invite-only staging, not the LAB server. Only the callback and login shell are
// anonymous on the app host. The other origin holds only the stock CAD runtime.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {common,plain,serve} from './assets.mjs';
import {pathToFileURL} from 'node:url';
import {configuredPublisher} from '../publishing.mjs';
import {githubGateway} from '../github-gateway.mjs';


const prefix='/api/cad/github/';
export function preview({origin,editorOrigin,clientId,secret,allowedUsers,site,fetchImpl,publish,reviewers}){
  if(!allowedUsers?.size || ![...allowedUsers].every(id=>/^[1-9]\d+$/.test(id)) || !clientId || !secret)
    throw Error('Sign-in and GitHub account IDs are required.');
  if(![origin,editorOrigin].every(o=>new URL(o).origin===o && o.startsWith('https://')) || origin===editorOrigin)
    throw Error('Set two separate HTTPS origins.');
  if(reviewers && (!Number.isSafeInteger(reviewers.until) || !Array.isArray(reviewers.ids) ||
      !reviewers.ids.every(id=>typeof id==='string' && /^[1-9]\d+$/.test(id)))) throw Error('Invalid review invitation.');
  const gateway=githubGateway({origin,clientId,secret,allowedUsers,reviewers,personalFork:true,fetchImpl,publish,images:publish?.images||null});
  const login=readFileSync(new URL('login.html',import.meta.url));
  let minute=0,auths=0,posts=0;
  return async(req,res)=>{
    try{
      if(!common(req,res,origin))return;
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' blob: data: https://raw.githubusercontent.com; font-src 'self' data:; frame-src "+editorOrigin+"; worker-src 'self' blob:");
      const path=req.url.split('?')[0];
      const signed=gateway.signedIn(req);
      if(path.startsWith(prefix)){
        const now=Math.floor(Date.now()/60000);
        if(now!==minute){minute=now;auths=posts=0;}
        if((path===prefix+'connect' && ++auths>30) || ++posts>300)return plain(res,429,'Try again shortly.');
        if(!signed && !['connect','session','disconnect','callback'].some(k=>path===prefix+k))return plain(res,401,'Sign in first.');
        if(!signed && Number(req.headers['content-length']||0)>2048)return plain(res,413);
        return await gateway(req,res);
      }
      if(!['HEAD','GET'].includes(req.method))return plain(res,405);
      if(path==='/sign-in.js')return serve(new URL('.',import.meta.url).pathname,path,req,res);
      if(!signed){
        if(path!=='/' && path!=='/index.html')return plain(res,404);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(login);
      }
      if(path==='/')return serve(site,'/index.html',req,res);
      if(!/^\/(assets\/|vendor\/|arrow-icon\.png$|index\.html$)/.test(path))return plain(res,404);
      // Only the authenticated transfer worker may fetch the two public STEP
      // objects. Keep the app, login, other workers and any API on self-only.
      if(/^\/assets\/DesktopWorker-[A-Za-z0-9_-]+\.js$/.test(path)) {
        const root='https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/';
        const urls=['0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00',
          'd5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1'].map(hash=>root+hash);
        res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src "+urls.join(' ')+"; frame-ancestors 'none'; base-uri 'none'");
      }
      return serve(site,path,req,res);
    }catch{if(!res.headersSent)plain(res,500,'Unable to open the preview.');else res.destroy();}
  };
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {CAD_ORIGIN:origin,CAD_EDITOR_ORIGIN:editorOrigin,CAD_GITHUB_CLIENT_ID:clientId,CAD_GITHUB_CLIENT_SECRET:secret,
    CAD_PREVIEW_USERS:invited}=process.env;
  const allowedUsers=new Set((invited||'').split(',').filter(Boolean));
  const reviewers=process.env.CAD_CARIBOU_REVIEW ? JSON.parse(process.env.CAD_CARIBOU_REVIEW) : undefined;
  const app=preview({origin,editorOrigin,clientId,secret,allowedUsers,reviewers,site:'/site',publish:configuredPublisher(process.env,{preview:true})});
  createServer({requestTimeout:45000},app).listen(8080,'0.0.0.0');
}
