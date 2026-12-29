// The single 243 MiB .wasm exceeds many browsers' cacheable response limit.
// Keep the pinned engine byte-for-byte, but cache independent gzip pieces.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

export function engine(runtime) {
  const manifest = JSON.parse(readFileSync(join(runtime,'build.json')));
  const entry = manifest.files.find(f=>f.file.endsWith('_bg.wasm'));
  const data = readFileSync(join(runtime,entry.file));
  if (createHash('sha256').update(data).digest('hex') !== entry.sha256) throw Error('Invalid CAD runtime');
  const pieces = [], size = 2 * 1024 * 1024;
  for(let offset=0;offset<data.length;offset+=size)
    pieces.push(gzipSync(data.subarray(offset,offset+size),{level:5}));
  const prefix='/engine-v1/'+entry.sha256+'/';
  const lengths=pieces.map(b=>b.length);
  const total=lengths.reduce((a,b)=>a+b,0);
  console.log('Engine:',data.length,'bytes →',total,'bytes in',pieces.length,'pieces');
  const startup = `
    // The same-origin bridge hands a local, verified .sc to SolidCraft's
    // native binary loader. One fixed in-memory path; never upload the file,
    // register a service worker or put user data into a URL or browser storage.
    // The bridge's file may still be on its way (a model cache it verifies first, bridge.html), so
    // it is asked for when SolidCraft fetches it, and may be a promise.
    const localPath=new URLSearchParams(location.search).get('open');
    if(localPath && /^[/]Caribou-PT15-([a-z]+|Work|Airframe)[.]sc$/.test(localPath) && window.parent!==window &&
       typeof window.parent.takeArrowFile==='function') {
      const take=window.parent.takeArrowFile;
      const original=window.fetch;
      window.fetch=function(input,options){
        const url=new URL(input instanceof Request?input.url:input,location.href);
        if(url.href===location.origin+localPath){
          window.fetch=original;
          return Promise.resolve(take()).then(file=>{
            const response=new Response(file,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(file.size)}});
            // SolidCraft verifies the final URL before accepting a same-origin download.
            Object.defineProperty(response,'url',{value:url.href});
            return response;
          });
        }
        return original.call(this,input,options);
      };
    }

    // Progress text for the chunked download. SolidCraft's loading screen changes between releases
    // (0.65: #solidcraft_loading span; 0.66: #solidcraft_progress bar and #solidcraft_progress_text),
    // so use its text element when there is one and our own otherwise: the download never needs it.
    document.querySelector('#solidcraft_progress')?.setAttribute('hidden', '');
    let label = document.querySelector('#solidcraft_loading span') || document.querySelector('#solidcraft_progress_text');
    if (!label) {
      label = document.createElement('div');
      label.style.cssText = 'position:fixed;left:50%;top:55%;transform:translateX(-50%);text-align:center';
      document.body.append(label);
    }
    label.className = '';
    label.style.font = '14px system-ui';
    const bar = document.createElement('progress');
    bar.style.cssText='width:min(72vw,360px);margin:18px 0 8px;accent-color:#4055bd';
    label.before(bar);
    const lengths=${JSON.stringify(lengths)}, total=${total};
    bar.max=total;
    let loaded=0, wasm;
    function progress() {
      bar.value=loaded;
      label.textContent=loaded===total ? 'Starting the geometry engine…' :
        'Loading SolidCraft · '+Math.floor(loaded/1048576)+' / '+Math.ceil(total/1048576)+' MB · '+Math.floor(loaded*100/total)+'%';
    }
    progress();
    async function piece(i) {
      for(let attempt=1;;attempt++) {
        try {
          const res=await fetch('${prefix}'+i,{cache:'force-cache',signal:AbortSignal.timeout(90000)});
          if(!res.ok)throw Error('HTTP '+res.status);
          const bytes=new Uint8Array(await res.arrayBuffer());
          if(bytes.length!==Math.min(${size},${data.length}-i*${size}))throw Error('Incomplete download');
          loaded+=lengths[i];progress();
          return bytes;
        } catch(err) {
          if(attempt>=4) throw err;
          label.textContent='Reconnecting · retaining completed downloads…';
          await new Promise(r=>setTimeout(r,1000*attempt));
        }
      }
    }
    try {
      // Bound in-flight work and feed the WebAssembly compiler in order.
      const queue=[];
      let next=0;
      const stream = new ReadableStream({
        async pull(controller) {
          while(queue.length<5 && next<lengths.length)
            queue.push(piece(next++).catch(error=>({error})));
          if(!queue.length){controller.close();return;}
          const chunk=await queue.shift();
          if(chunk.error) { controller.error(chunk.error);return; }
          controller.enqueue(chunk);
        }
      });
      wasm = await init({module_or_path:new Response(stream,{headers:{'Content-Type':'application/wasm'}})});
      // How much of its 4 GB the engine holds, for the bridge's memory warning (bridge.html engineBytes).
      window.arrowEngineMemory = wasm && wasm.memory;
    } catch(err) {
      label.textContent='SolidCraft could not start. Close and reopen to retry. '+String(err.message).slice(0,140);
      window.parent.postMessage({type:'cad-startup-error',error:label.textContent},location.origin);
      throw err;
    }
  `;
  const index=readFileSync(join(runtime,'index.html'),'utf8')
    .replace(/<link rel="preload"[^>]*\.wasm"[^>]*>/g,'')
    .replace(/const wasm = await init\(.*?\);/,()=>startup)
    .replace('if ("serviceWorker" in navigator)', 'if (false)');
  if (!index.includes(prefix) || index.includes('rel="preload" href="./solidcraft-web-')) throw Error('Unexpected SolidCraft loader');
  return (req,res) => {
    const path=req.url.split('?')[0];
    if(path==='/' || path==='/index.html') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      res.end(index);return true;
    }
    if(!path.startsWith(prefix))return false;
    const part=path.slice(prefix.length);
    if(!/^\d+$/.test(part)|| !pieces[Number(part)]){res.writeHead(404);res.end();return true;}
    const bytes=pieces[Number(part)];
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Encoding':'gzip','Content-Length':bytes.length,
      'Cache-Control':'public, max-age=31536000, immutable'});
    res.end(bytes);return true;
  };
}
