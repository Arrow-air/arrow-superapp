import type { MeshRequest, ModelMeshes, BodyMesh } from './CompareLoader';

// Private operator-built display meshes. Never used to save, measure or release a model.
// A cache miss, older preview server or decode problem falls back to the .sc viewer.
export async function displayCache(o:MeshRequest):Promise<ModelMeshes|undefined>{
  const head=o.draft||o.base;
  if(!/^[a-f0-9]{40}$/.test(head)||!/^[a-f0-9]{40}$/.test(o.base)||!/^[a-z0-9-]+$/.test(o.part))return;
  try{
    const r=await fetch('/cad-preview/display/'+o.part+'/'+o.base+'/'+head,{signal:o.signal,cache:'no-store'});
    if(!r.ok||!r.headers.get('Content-Type')?.includes('application/json'))return;
    const m=await r.json();
    if(m.format!==1||m.base!==o.base||m.head!==head||m.part!==o.part||m.count!==o.expected||
      !Array.isArray(m.bodies)||m.bodies.length!==o.expected)return;
    function bytes(s:string){
      const string=atob(s), out=new Uint8Array(string.length);
      for(let i=0;i<string.length;i++)out[i]=string.charCodeAt(i);
      return out.buffer;
    }
    const bodies:BodyMesh[]=m.bodies.map((b:{name:string;visible:boolean;tolerance:number;positions:string;index:string;width:number})=>{
      if(b.width!==2&&b.width!==4)throw Error('Invalid index');
      const positions=new Float32Array(bytes(b.positions));
      if(!positions.every(Number.isFinite))throw Error('Non-finite point');
      return {name:b.name,visible:b.visible,tolerance:b.tolerance,positions,
        index:b.width===2?new Uint16Array(bytes(b.index)):new Uint32Array(bytes(b.index))};
    });
    return {count:o.expected,bodies};
  }catch{
    if(o.signal.aborted)throw new DOMException('Cancelled','AbortError');
    return;
  }
}
