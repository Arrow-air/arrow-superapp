import {createReadStream,statSync} from 'node:fs';
import {join,extname} from 'node:path';
export const plain=(res,status,text='')=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});res.end(text);};
const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.woff':'font/woff','.json':'application/json',
  '.wasm':'application/wasm','.webmanifest':'application/manifest+json','.txt':'text/plain','.glb':'model/gltf-binary'};
export function serve(root,path,req,res) {
  const type=types[extname(path)];
  if(!type || !/^\/[\w./-]+$/.test(path) || path.includes('/.') || path.includes('//'))return plain(res,404);
  const file=join(root,path), stat=statSync(file,{throwIfNoEntry:false});
  if(!stat?.isFile())return plain(res,404);
  res.writeHead(200,{'Content-Type':type,'Content-Length':stat.size});
  if(req.method==='HEAD')return res.end();
  createReadStream(file).on('error',()=>res.destroy()).pipe(res);
}
export function common(req,res,origin){
  // Its own process for this origin. The editor and the app are the same site (arrowair.com), so
  // Chrome would otherwise run them on one thread, and SolidCraft's long single-threaded work
  // (about 30 s to open Frame) would freeze the app page, its progress text included.
  res.setHeader('Origin-Agent-Cluster','?1');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.url==='/healthz'){plain(res,200,'ok');return false;}
  if(req.headers.host!==new URL(origin).host || !/^\/(?!\/)/.test(req.url)){plain(res,404);return false;}
  return true;
}
