// Static runtime on a separate origin. No access to app credentials or app files.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {common,plain,serve} from './assets.mjs';
import {engine} from './transfer.mjs';
const {CAD_ORIGIN:origin,CAD_EDITOR_ORIGIN:editorOrigin}=process.env;
if(![origin,editorOrigin].every(o=>new URL(o).origin===o && o.startsWith('https://')) || origin===editorOrigin)
  throw Error('Set two separate HTTPS origins.');
const production=readFileSync('/bridge.html','utf8');
const bridge=production.replace("'https://app.arrowair.com'",JSON.stringify(origin));
const staticEditor=engine('/runtime');
createServer((req,res)=>{
  if(!common(req,res,editorOrigin))return;
  res.setHeader('Content-Security-Policy',"frame-ancestors 'self' "+origin+" https://app.arrowair.com; connect-src 'self' blob: https://supabase.arrowair.com/storage/v1/object/public/sa-cad-pt15-public-v1/sha256/; base-uri 'none'; object-src 'none'; form-action 'none'");
  if(!['GET','HEAD'].includes(req.method))return plain(res,405);
  const path=req.url.split('?')[0];
  if(path==='/bridge.html' || path==='/app-bridge.html'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(path==='/app-bridge.html' ? production : bridge);
  }
  if(!staticEditor(req,res))serve('/runtime',req.url.split('?')[0],req,res);
}).listen(8081,'0.0.0.0');
