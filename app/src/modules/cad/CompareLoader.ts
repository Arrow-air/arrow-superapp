import { shallowRef } from 'vue';
import {quickMesh} from './QuickMesh';
import { displayCache } from './ReviewCache';
// Display meshes for one Caribou section revision, read through a hidden, isolated
// SolidCraft bridge (bridge.html?mesh=1). Only triangles cross the frame boundary;
// nothing is saved. Finished results stay in memory so later views are instant.
export interface BodyMesh {
  name: string; visible: boolean; tolerance: number;
  positions?: Float32Array; index?: Uint16Array | Uint32Array; error?: string;
}
export interface ModelMeshes { count: number; bodies: BodyMesh[] }
export interface MeshRequest {
  origin: string; part: string; base: string; draft: string; expected: number; label: string;
  document?: string; host: HTMLElement; signal: AbortSignal; progress: (text: string) => void;
}

const done = new Map<string, ModelMeshes>();
// Display only. Exact source text + runtime; never use a section name, branch or
// mutable URL as the identity. No STEP bytes, storage writes or cross-tab sharing.
const recent = new Map<string,ModelMeshes>();
// Changes whenever display meshes are kept or cleared, so pictures of a change can follow them.
export const displays = shallowRef(0);
function keyFor(origin:string,text:string) { return origin+'\0'+text; }
export function hasDisplay(origin:string,text:string) {
  return recent.has(keyFor(origin,text));
}
export function cachedDisplay(origin:string,text:string) {
  return recent.get(keyFor(origin,text));
}
export function rememberDisplay(origin:string,text:string,model:ModelMeshes) {
  if (!text.includes('"step_blob"') || !Number.isSafeInteger(model?.count) ||
      model.count<1 || model.count>4096 || !Array.isArray(model.bodies) ||
      model.count!==model.bodies.length || model.bodies.some(b=>!valid(b)||b.error)) return;
  const key=keyFor(origin,text);
  recent.delete(key);
  recent.set(key,model);
  while(recent.size>4) recent.delete(recent.keys().next().value as string);
  displays.value++;
}
export function clearDisplays() { recent.clear(); displays.value++; }

export async function publicDisplay(
  origin:string, text:string, signal:AbortSignal, name?:string, sized?:(bytes:number)=>void,
) {
  const hit=recent.get(keyFor(origin,text));
  if(hit)return hit;
  const model=await quickMesh(text,signal,name,sized).catch(()=>undefined);
  if(!model||signal.aborted)return;
  rememberDisplay(origin,text,model);
  return recent.get(keyFor(origin,text));
}

export async function readMeshes(o: MeshRequest): Promise<ModelMeshes> {
  if (o.document !== undefined) {
    const hit=await publicDisplay(o.origin,o.document,o.signal);
    if (hit) return hit;
    const result=await open(o);
    if(!o.signal.aborted) rememberDisplay(o.origin,o.document,result);
    return result;
  }
  const key = [o.origin, o.part, o.base, o.draft || 'original', o.expected].join('|');
  const hit = done.get(key);
  if (hit) { done.delete(key); done.set(key, hit); return hit; }
  const cached = await displayCache(o);
  const result = cached && cached.bodies.every(valid) ? cached : await open(o);
  done.set(key, result);
  while (done.size > 3) done.delete(done.keys().next().value as string);
  return result;
}

function valid(b: BodyMesh): boolean {
  if (typeof b?.name !== 'string' || typeof b.tolerance !== 'number' || typeof b.visible !== 'boolean') return false;
  if (b.error) return typeof b.error === 'string' && !b.positions;
  const p = b.positions, ix = b.index;
  if (!(p instanceof Float32Array) || !(ix instanceof Uint16Array || ix instanceof Uint32Array)) return false;
  if (!p.every(Number.isFinite) || !p.length || p.length % 3 || !ix.length || ix.length % 3) return false;
  const n = p.length / 3;
  for (let i = 0; i < ix.length; i++) if (ix[i] >= n) return false;
  return true;
}

function open(o: MeshRequest): Promise<ModelMeshes> {
  return new Promise((resolve, reject) => {
    if (o.signal.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const frame = document.createElement('iframe');
    const url = new URL(location.origin === 'https://app.arrowair.com' ? '/app-bridge.html' : '/bridge.html', o.origin);
    if(o.document!==undefined) url.searchParams.set('mesh','inline');
    else {
      url.searchParams.set('part', o.part);
      url.searchParams.set('mesh', '1');
      if (o.draft) url.searchParams.set('draft', o.draft);
    }
    Object.assign(frame, { title: 'SolidCraft mesh reader · ' + o.label, tabIndex: -1, referrerPolicy: 'no-referrer' });
    frame.setAttribute('aria-hidden', 'true');
    frame.inert = true;
    let port: MessagePort | undefined, timer = 0, count = -1;
    const idle = (ms: number, message: string) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish(message), ms);
    };
    const finish = (error?: string, value?: ModelMeshes) => {
      window.removeEventListener('message', hello);
      o.signal.removeEventListener('abort', cancel);
      window.clearTimeout(timer);
      port?.close();
      frame.remove();
      if (error === undefined) resolve(value!);
      else reject(o.signal.aborted ? new DOMException('Cancelled', 'AbortError') : Error(error));
    };
    const cancel = () => finish('Cancelled');
    function receive(data: any) {
      if (data?.error) return finish(o.label + ' could not be read in SolidCraft.');
      if (data?.changed) return;
      if (!data?.request) {
        if (!Number.isSafeInteger(data?.count) || (o.document===undefined ? data.count!==o.expected : data.count<1 || data.count>4096) || data.errors)
          return finish(o.label + ' is incomplete: ' + data?.count + ' of ' + o.expected + ' bodies' +
            (data?.errors ? ', ' + data.errors + ' feature errors' : '') + '.');
        count = data.count;
        o.progress('reading ' + count + ' bodies…');
        idle(120000, o.label + ' stopped responding while reading meshes.');
        port!.postMessage({ method: 'mesh', request: 1 });
        return;
      }
      if (data.request !== 1 || count < 0) return;
      if (data.progress) {
        const [i, n] = data.progress;
        o.progress('reading meshes ' + Math.floor(i * 100 / n) + '%');
        idle(120000, o.label + ' stopped responding while reading meshes.');
        return;
      }
      const bodies: BodyMesh[] = data.meshes;
      if (data.count !== count || !Array.isArray(bodies) || bodies.length !== count || !bodies.every(valid))
        return finish(o.label + ' returned incomplete meshes.');
      finish(undefined, { count, bodies });
    }
    function hello(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.origin !== o.origin) return;
      if (e.data?.type === 'cad-startup-error') return finish('SolidCraft could not start.');
      if (e.data !== 'arrow.package.v1' || !e.ports[0] || port) return;
      port = e.ports[0];
      port.onmessage = ({ data }) => receive(data);
      if(o.document!==undefined) port.postMessage({method:'load',text:o.document});
      o.progress('opening the model…');
      idle(180000, o.label + ' did not finish opening.');
    }
    window.addEventListener('message', hello);
    o.signal.addEventListener('abort', cancel, { once: true });
    // The engine is ~90 MB once; over a VPN it can take minutes before the bridge answers.
    idle(300000, 'SolidCraft did not start for ' + o.label + '. Check the connection and retry.');
    o.progress('starting SolidCraft…');
    frame.src = url.href;
    o.host.append(frame);
  });
}
